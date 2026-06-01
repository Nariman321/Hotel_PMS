"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  changeHousekeepingSchema,
  evaluateHousekeepingTransition,
  type HousekeepingErrorKey,
  type HousekeepingRole,
} from "./validation";

/**
 * Hotel PMS — Server Action смены Housekeeping_Status (tasks 7.2–7.5).
 *
 * Доступ: HOUSEKEEPER и HOTEL_OWNER (Req 10.2, 10.4). RECEPTIONIST к
 * управлению уборкой не допущен (Req 2.7). `requireRole` бросает ДО
 * Prisma; конкретное правило перехода (по роли + текущему статусу)
 * проверяет чистая `evaluateHousekeepingTransition` (Req 10.2–10.4).
 *
 * Логирование (task 7.5, Req 13.1): на успехе пишем
 * `HousekeepingStatusHistory` (fromStatus/toStatus/changedBy) + AuditLog
 * `HOUSEKEEPING_STATUS_CHANGE` в той же транзакции. Идемпотентность:
 * если статус не меняется (current == next) — no-op success без записи.
 *
 * Booking_Grid подхватит изменение через long-polling `/api/grid`
 * (сигнатура учитывает housekeepingStatus, task 4.9/7.6, Req 10.6/10.7).
 */

export type HousekeepingResult =
  | { readonly ok: true; readonly roomId: string }
  | { readonly ok: false; readonly formError: HousekeepingErrorKey };

export async function changeHousekeepingStatus(input: {
  roomId?: unknown;
  status?: unknown;
}): Promise<HousekeepingResult> {
  const tenant = await resolveTenant();
  // Допускаем HOUSEKEEPER и HOTEL_OWNER (Req 10.2, 10.4).
  const session = await requireRole("HOTEL_OWNER", "HOUSEKEEPER")();

  const parsed = changeHousekeepingSchema.safeParse({
    roomId: input.roomId,
    status: input.status,
  });
  if (!parsed.success) {
    return { ok: false, formError: "errors.housekeeping.statusInvalid" };
  }
  const { roomId, status: nextStatus } = parsed.data;
  const role = session.role as HousekeepingRole;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const room = await tx.room.findFirst({
        where: { id: roomId, tenantId: tenant.id, deletedAt: null },
        select: { id: true, housekeepingStatus: true },
      });
      if (!room) {
        return {
          ok: false as const,
          formError: "errors.housekeeping.roomNotFound" as const,
        };
      }

      // Чистое правило перехода (Req 10.2–10.4).
      const denial = evaluateHousekeepingTransition(
        role,
        room.housekeepingStatus,
        nextStatus,
      );
      if (denial) {
        return { ok: false as const, formError: denial };
      }

      // Идемпотентность: статус не меняется → no-op success.
      if (room.housekeepingStatus === nextStatus) {
        return { ok: true as const, roomId };
      }

      await tx.room.update({
        where: { id: roomId },
        data: { housekeepingStatus: nextStatus },
      });

      // Req 13.1: история + аудит в той же транзакции.
      await tx.housekeepingStatusHistory.create({
        data: {
          tenantId: tenant.id,
          roomId,
          fromStatus: room.housekeepingStatus,
          toStatus: nextStatus,
          changedBy: session.userId,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "HOUSEKEEPING_STATUS_CHANGE",
          entityType: "Room",
          entityId: roomId,
          outcome: "SUCCESS",
          payload: { from: room.housekeepingStatus, to: nextStatus },
        },
      });

      return { ok: true as const, roomId };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/housekeeping`);
      revalidatePath(`/${tenant.slug}/grid`);
    }
    return result;
  } catch (err) {
    console.error("[housekeeping:change] failed", err);
    return { ok: false, formError: "errors.housekeeping.unknown" };
  }
}
