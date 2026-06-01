"use server";

import { revalidatePath } from "next/cache";

import { Prisma, prisma, withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { evaluateRoomLimit } from "../rooms/rooms/plan-limit";
import { ROOM_INITIAL_HOUSEKEEPING_STATUS } from "../rooms/rooms/validation";
import { setSetupFlag } from "./setup-progress";
import {
  bulkRoomsSchema,
  fieldErrorsFromZod,
  rawBulkRoomsFromFormData,
  roomNumbersForRange,
  type BulkRoomsErrorKey,
  type BulkRoomsFieldErrors,
} from "./rooms-validation";

/**
 * Hotel PMS — Server Actions шага ROOMS Onboarding_Wizard (task 9.4,
 * Req 18.8–18.11, 3.6, 3.8, 11.5, 13.3, 13.4).
 *
 * `bulkCreateRoomsAction` создаёт все Room диапазона в ОДНОЙ транзакции
 * (Req 18.9). Если хотя бы один номер уже существует у тенанта — операция
 * отклоняется ЦЕЛИКОМ, не создаётся ни одного Room, и возвращается
 * перечень конфликтующих номеров (Req 18.10). Каждому Room ставится
 * указанный Room_Type, этаж и Housekeeping_Status = CLEAN (Req 18.9, 3.8).
 * Соблюдается лимит плана (Req 11.5): создание не должно превысить
 * `roomLimit`.
 *
 * `completeRoomsStepAction` завершает шаг при наличии ≥1 Room (Req 18.11)
 * и ставит `setupRooms = true` + аудит Setup_Progress (Req 18.14, 18.18).
 */

export type BulkCreateRoomsActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: BulkRoomsFieldErrors;
      readonly formError?: BulkRoomsErrorKey;
      /** Конфликтующие номера для сообщения Req 18.10. */
      readonly conflicts?: readonly string[];
    }
  | { readonly ok: true; readonly created: number };

export async function bulkCreateRoomsAction(
  _prev: BulkCreateRoomsActionState,
  formData: FormData,
): Promise<BulkCreateRoomsActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = bulkRoomsSchema.safeParse(rawBulkRoomsFromFormData(formData));
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const input = parsed.data;
  const numbers = roomNumbersForRange(input.rangeStart, input.rangeEnd);

  // Лимит плана (Req 11.5): читаем roomLimit с глобальной таблицы.
  let planRoomLimit: number | null = null;
  try {
    const tenantWithPlan = await prisma.tenant.findUnique({
      where: { id: tenant.id },
      select: { subscriptionPlan: { select: { roomLimit: true } } },
    });
    planRoomLimit = tenantWithPlan?.subscriptionPlan?.roomLimit ?? null;
  } catch (err) {
    console.error("[onboarding:rooms:bulk] plan lookup failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.rooms.unknown",
    };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      // Room_Type должен существовать в этом тенанте и быть активным
      // (Req 18.8). Проверка внутри транзакции против TOCTOU.
      const roomType = await tx.roomType.findFirst({
        where: { id: input.roomTypeId, tenantId: tenant.id, deletedAt: null },
        select: { id: true },
      });
      if (!roomType) {
        return {
          ok: false as const,
          fieldErrors: {
            roomTypeId: "errors.onboarding.rooms.roomTypeNotFound",
          } as BulkRoomsFieldErrors,
        };
      }

      // Req 18.10: если хотя бы один номер диапазона уже есть у тенанта —
      // отклоняем всё, перечисляя конфликтующие номера. Учитываем только
      // активные (deletedAt IS NULL) — partial unique index работает по
      // ним же (Req 3.7).
      const existing = await tx.room.findMany({
        where: {
          tenantId: tenant.id,
          deletedAt: null,
          number: { in: numbers },
        },
        select: { number: true },
      });
      if (existing.length > 0) {
        const conflicts = existing.map((r) => r.number).sort();
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            userId: session.userId,
            eventType: "ROOM_CREATE",
            entityType: "Room",
            entityId: null,
            outcome: "FAILURE",
            payload: {
              via: "onboarding_bulk",
              reason: "numbers_taken",
              roomTypeId: input.roomTypeId,
              floor: input.floor,
              requested: numbers.length,
              conflicts,
            },
          },
        });
        return {
          ok: false as const,
          formError: "errors.onboarding.rooms.numbersTaken" as const,
          conflicts,
        };
      }

      // Req 11.5: создание не должно превысить лимит плана. Считаем
      // активные Room и проверяем, что текущее + размер диапазона ≤ лимит.
      const currentCount = await tx.room.count({
        where: { tenantId: tenant.id, deletedAt: null },
      });
      const decision = evaluateRoomLimit(
        currentCount + numbers.length - 1,
        planRoomLimit,
      );
      if (!decision.allowed) {
        return {
          ok: false as const,
          formError: "errors.onboarding.rooms.roomLimitReached" as const,
        };
      }

      // Создаём все Room диапазона. createMany — одна SQL-вставка, атомарна
      // в транзакции (Req 18.9). FK на Room_Type гарантирует целостность.
      await tx.room.createMany({
        data: numbers.map((number) => ({
          tenantId: tenant.id,
          number,
          roomTypeId: input.roomTypeId,
          floor: input.floor,
          housekeepingStatus: ROOM_INITIAL_HOUSEKEEPING_STATUS,
        })),
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_CREATE",
          entityType: "Room",
          entityId: null,
          outcome: "SUCCESS",
          payload: {
            via: "onboarding_bulk",
            roomTypeId: input.roomTypeId,
            floor: input.floor,
            rangeStart: input.rangeStart,
            rangeEnd: input.rangeEnd,
            created: numbers.length,
          },
        },
      });

      return { ok: true as const, created: numbers.length };
    });

    if (!result.ok) {
      if ("fieldErrors" in result && result.fieldErrors) {
        return { ok: false, fieldErrors: result.fieldErrors };
      }
      return {
        ok: false,
        fieldErrors: {},
        formError: result.formError,
        conflicts: "conflicts" in result ? result.conflicts : undefined,
      };
    }

    revalidatePath(`/${tenant.slug}/onboarding`);
    return { ok: true, created: result.created };
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // Гонка: номер заняли между pre-check и createMany. Откат всей
      // транзакции уже произошёл (Req 18.10 — ни одного Room).
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.onboarding.rooms.numbersTaken",
      };
    }
    console.error("[onboarding:rooms:bulk] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.rooms.unknown",
    };
  }
}

/** Результат завершения шага ROOMS. */
export type CompleteRoomsStepResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly formError: BulkRoomsErrorKey };

/**
 * Завершает шаг ROOMS: требует ≥1 Room (Req 18.11), затем ставит
 * `setupRooms = true` + аудит Setup_Progress (Req 18.14, 18.18).
 */
export async function completeRoomsStepAction(): Promise<CompleteRoomsStepResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  try {
    const count = await withTenant(tenant.id, async (tx) =>
      tx.room.count({ where: { tenantId: tenant.id, deletedAt: null } }),
    );
    if (count < 1) {
      return { ok: false, formError: "errors.onboarding.rooms.needAtLeastOne" };
    }

    await prisma.$transaction(async (tx) => {
      await setSetupFlag(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        step: "ROOMS",
        value: true,
      });
    });

    revalidatePath(`/${tenant.slug}`, "layout");
    return { ok: true };
  } catch (err) {
    console.error("[onboarding:rooms:complete] failed", err);
    return { ok: false, formError: "errors.onboarding.rooms.unknown" };
  }
}
