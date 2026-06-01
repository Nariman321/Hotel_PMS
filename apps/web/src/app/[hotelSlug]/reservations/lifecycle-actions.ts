"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";
import { todayIsoInTimezone } from "@hotel-pms/shared";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { recordReservationChange } from "./change-log";
import { isSettled, outstandingBalance } from "./folio-balance";
import { type ReservationErrorKey } from "./validation";

/**
 * Hotel PMS — Server Actions жизненного цикла Reservation: check-in,
 * check-out, no-show (tasks 5.1–5.3). Walk-in (5.4), reopen/closeAgain
 * Folio (5.5/5.6) — отдельными задачами в этом же модуле/рядом.
 *
 * Общие принципы:
 *   - RBAC `requireRole("HOTEL_OWNER","RECEPTIONIST")` ДО Prisma
 *     (Req 6.1, 6.4). HOUSEKEEPER не управляет бронями (Req 2.8).
 *   - Все мутации — внутри `withTenant` (RLS). ChangeLog + AuditLog в
 *     той же транзакции (Req 5.12, 13.3, 13.4).
 *   - Сравнение дат — в часовом поясе тенанта (Req 6.1, 6.3, 6.9).
 */

/** Общий дискриминированный результат lifecycle-операций. */
export type LifecycleResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly formError: ReservationErrorKey };

/** ISO `YYYY-MM-DD` → UTC ms (для сравнения календарных дат). */
function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

function badId(): LifecycleResult {
  return { ok: false, formError: "errors.reservation.notFound" };
}

// =========================================================================
// checkIn (task 5.1, Req 6.1, 6.2, 6.3)
// =========================================================================

/**
 * Server Action `checkIn` (Req 6.1, 6.2, 6.3).
 *
 * Переводит Reservation `BOOKED` → `CHECKED_IN`, фиксируя `checkedInAt`
 * (момент с точностью до секунды; храним UTC, отображаем в TZ тенанта).
 * Правила:
 *   - статус должен быть `BOOKED` и Room назначен (он всегда назначен в
 *     нашей модели — FK NOT NULL) → иначе `checkInWrongStatus` (Req 6.2);
 *   - текущая дата в TZ тенанта не должна быть строго раньше даты заезда
 *     → иначе `checkInTooEarly` (Req 6.3).
 */
export async function checkIn(reservationId: string): Promise<LifecycleResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();
  if (typeof reservationId !== "string" || reservationId.length === 0) {
    return badId();
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id: reservationId, tenantId: tenant.id },
        select: { id: true, status: true, checkInDate: true, roomId: true },
      });
      if (!current) {
        return badId();
      }
      // Req 6.2: только BOOKED + назначенный Room.
      if (current.status !== "BOOKED" || !current.roomId) {
        return {
          ok: false as const,
          formError: "errors.reservation.checkInWrongStatus" as const,
        };
      }
      // Req 6.3: сегодня (в TZ тенанта) не раньше даты заезда.
      const todayMs = isoToUtcMs(todayIsoInTimezone(tenant.timezone));
      const checkInMs = isoToUtcMs(
        current.checkInDate.toISOString().slice(0, 10),
      );
      if (todayMs < checkInMs) {
        return {
          ok: false as const,
          formError: "errors.reservation.checkInTooEarly" as const,
        };
      }

      await tx.reservation.update({
        where: { id: reservationId },
        data: { status: "CHECKED_IN", checkedInAt: new Date() },
      });
      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId,
        userId: session.userId,
        changeType: "CHECK_IN",
        payload: {},
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_CHECK_IN",
          entityType: "Reservation",
          entityId: reservationId,
          outcome: "SUCCESS",
          payload: {},
        },
      });
      return { ok: true as const, id: reservationId };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/grid`);
      revalidatePath(`/${tenant.slug}/reservations/${reservationId}`);
    }
    return result;
  } catch (err) {
    console.error("[reservation:checkIn] failed", err);
    return { ok: false, formError: "errors.reservation.unknown" };
  }
}

// =========================================================================
// checkOut (task 5.2, Req 6.4, 6.5, 6.6, 6.7)
// =========================================================================

/**
 * Server Action `checkOut` (Req 6.4–6.7).
 *
 * Переводит Reservation `CHECKED_IN` → `CHECKED_OUT` при условии нулевого
 * непогашенного остатка Folio. Дополнительно:
 *   - статус должен быть `CHECKED_IN` → иначе `checkOutWrongStatus`
 *     (Req 6.5);
 *   - outstanding balance должен быть `0.00` → иначе `outstandingBalance`
 *     (Req 6.6);
 *   - на успехе: `checkedOutAt`, Folio → `CLOSED` (Req 6.7, новые
 *     начисления/оплаты отклоняются на уровне БД-триггера 1.6), Room
 *     Housekeeping_Status → `DIRTY` (Req 6.4).
 *
 * Баланс считаем по charges/payments Folio внутри транзакции
 * (`outstandingBalance` — чистая логика, Req 9.5).
 */
export async function checkOut(
  reservationId: string,
): Promise<LifecycleResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();
  if (typeof reservationId !== "string" || reservationId.length === 0) {
    return badId();
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id: reservationId, tenantId: tenant.id },
        select: {
          id: true,
          status: true,
          roomId: true,
          folio: {
            select: {
              id: true,
              charges: { select: { amount: true } },
              payments: { select: { amount: true } },
            },
          },
        },
      });
      if (!current) {
        return badId();
      }
      // Req 6.5: только CHECKED_IN.
      if (current.status !== "CHECKED_IN") {
        return {
          ok: false as const,
          formError: "errors.reservation.checkOutWrongStatus" as const,
        };
      }

      // Req 6.6: непогашенный остаток должен быть 0.00.
      const chargeAmounts = current.folio?.charges.map((c) => c.amount) ?? [];
      const paymentAmounts = current.folio?.payments.map((p) => p.amount) ?? [];
      if (!isSettled(chargeAmounts, paymentAmounts)) {
        return {
          ok: false as const,
          formError: "errors.reservation.outstandingBalance" as const,
          outstanding: outstandingBalance(
            chargeAmounts,
            paymentAmounts,
          ).toFixed(2),
        };
      }

      await tx.reservation.update({
        where: { id: reservationId },
        data: { status: "CHECKED_OUT", checkedOutAt: new Date() },
      });

      // Req 6.7: закрыть Folio (новые операции блокирует триггер).
      if (current.folio) {
        await tx.folio.update({
          where: { id: current.folio.id },
          data: {
            state: "CLOSED",
            closedAt: new Date(),
            closedBy: session.userId,
          },
        });
      }

      // Req 6.4: Housekeeping_Status Room → DIRTY (+ история — task 7.5
      // расширит; здесь фиксируем сам переход).
      await tx.room.update({
        where: { id: current.roomId },
        data: { housekeepingStatus: "DIRTY" },
      });

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId,
        userId: session.userId,
        changeType: "CHECK_OUT",
        payload: {},
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_CHECK_OUT",
          entityType: "Reservation",
          entityId: reservationId,
          outcome: "SUCCESS",
          payload: {},
        },
      });
      return { ok: true as const, id: reservationId };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/grid`);
      revalidatePath(`/${tenant.slug}/reservations/${reservationId}`);
    }
    // Сужаем тип результата к LifecycleResult (поле outstanding —
    // диагностическое, в публичный контракт не входит).
    return result.ok
      ? { ok: true, id: result.id }
      : { ok: false, formError: result.formError };
  } catch (err) {
    console.error("[reservation:checkOut] failed", err);
    return { ok: false, formError: "errors.reservation.unknown" };
  }
}

// =========================================================================
// markNoShow (task 5.3, Req 6.9)
// =========================================================================

/** Порог просрочки заезда для NO_SHOW — 24 часа (Req 6.9). */
const NO_SHOW_OVERDUE_MS = 24 * 60 * 60 * 1000;

/**
 * Server Action `markNoShow` (Req 6.9).
 *
 * Переводит Reservation `BOOKED` → `NO_SHOW`, доступно ТОЛЬКО когда
 * текущее время в TZ тенанта превышает дату заезда более чем на 24 часа.
 * Дату заезда трактуем как начало дня (UTC midnight `@db.Date`); порог —
 * `checkInDate + 24h`. Иначе/при ином статусе → `noShowNotAllowed`.
 */
export async function markNoShow(
  reservationId: string,
): Promise<LifecycleResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();
  if (typeof reservationId !== "string" || reservationId.length === 0) {
    return badId();
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id: reservationId, tenantId: tenant.id },
        select: { id: true, status: true, checkInDate: true },
      });
      if (!current) {
        return badId();
      }
      if (current.status !== "BOOKED") {
        return {
          ok: false as const,
          formError: "errors.reservation.noShowNotAllowed" as const,
        };
      }
      // Req 6.9: заезд просрочен > 24 часов.
      const overdueThreshold =
        current.checkInDate.getTime() + NO_SHOW_OVERDUE_MS;
      if (Date.now() <= overdueThreshold) {
        return {
          ok: false as const,
          formError: "errors.reservation.noShowNotAllowed" as const,
        };
      }

      await tx.reservation.update({
        where: { id: reservationId },
        data: { status: "NO_SHOW", noShowAt: new Date() },
      });
      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId,
        userId: session.userId,
        changeType: "MARK_NO_SHOW",
        payload: {},
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_NO_SHOW",
          entityType: "Reservation",
          entityId: reservationId,
          outcome: "SUCCESS",
          payload: {},
        },
      });
      return { ok: true as const, id: reservationId };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/grid`);
      revalidatePath(`/${tenant.slug}/reservations/${reservationId}`);
    }
    return result;
  } catch (err) {
    console.error("[reservation:markNoShow] failed", err);
    return { ok: false, formError: "errors.reservation.unknown" };
  }
}
