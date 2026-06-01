"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

/**
 * Hotel PMS — переключатель включённости Booking_Engine (task 8.11, Req
 * 17.26, 17.27, 17.28).
 *
 * Флаг `Tenant.bookingEngineEnabled` (default false). Меняет только
 * HOTEL_OWNER. Tenant — глобальная таблица (RLS нет), пишем через
 * глобальный `prisma`; cross-tenant защищён `requireRole(...)()`
 * (tenant-scoped по URL) + явным `where: { id: tenant.id }`.
 */

export type BookingEngineToggleResult =
  | { readonly ok: true; readonly enabled: boolean }
  | { readonly ok: false };

export async function setBookingEngineEnabled(
  enabled: boolean,
): Promise<BookingEngineToggleResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  try {
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { bookingEngineEnabled: enabled === true },
    });
    await prisma.auditLog.create({
      data: {
        tenantId: tenant.id,
        userId: session.userId,
        eventType: "BOOKING_ENGINE_TOGGLE",
        entityType: "Tenant",
        entityId: tenant.id,
        outcome: "SUCCESS",
        payload: { enabled: enabled === true },
      },
    });
    revalidatePath(`/${tenant.slug}/settings`);
    return { ok: true, enabled: enabled === true };
  } catch (err) {
    console.error("[booking-engine:toggle] failed", err);
    return { ok: false };
  }
}
