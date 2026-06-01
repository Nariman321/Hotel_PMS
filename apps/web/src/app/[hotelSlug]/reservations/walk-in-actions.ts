"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";
import { todayIsoInTimezone } from "@hotel-pms/shared";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  isoDateToUtcDate as guestIsoDateToUtcDate,
  makeCreateGuestSchema,
  shapeGuestInput,
  type RawGuestInput,
} from "../guests/validation";
import { recordReservationChange } from "./change-log";
import { isReservationOverlapError } from "./overlap";
import {
  isoDateToUtcDate,
  nightsBetween,
  type ReservationErrorKey,
  type ReservationFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Action `walkIn` (task 5.4, Req 16.1–16.9).
 *
 * Одна логическая операция в одной транзакции (Req 16.1): создание/
 * подтягивание Guest + создание Reservation + переход в `CHECKED_IN` +
 * создание Folio + ChangeLog (CREATE и CHECK_IN) + AuditLog. При сбое
 * любой под-операции вся транзакция откатывается — Guest не остаётся
 * (Req 16.8, acceptance задачи).
 *
 * Параметры (Req 16.2): либо `guestId` существующего гостя тенанта,
 * либо `newGuest` (атрибуты по Req 7); `roomId`; даты (checkIn = сегодня
 * в TZ тенанта по Req 16.2, checkOut строго больше); `guestsCount` 1..10.
 *
 * Housekeeping (Req 16.4, 16.5):
 *   - `OUT_OF_ORDER` → жёсткий отказ `roomOutOfOrder` (Req 16.5);
 *   - не `CLEAN`/`INSPECTED` → требует `confirmHousekeeping=true`,
 *     иначе возвращаем `housekeepingNotReady` как предупреждение
 *     (Req 16.4 — явное подтверждение).
 *
 * Pricing (Req 16.3): расчёт стоимости — Pricing_Service (task 6.x).
 * Здесь, как и в `createReservation`, ставим `needsManualPricing=true`
 * и `totalAmount=0.00` до подключения 6.x.
 */

export type WalkInResult =
  | {
      readonly ok: false;
      readonly fieldErrors: ReservationFieldErrors;
      readonly formError?: ReservationErrorKey;
      /** true, когда нужен повторный вызов с confirmHousekeeping=true. */
      readonly needsHousekeepingConfirm?: boolean;
    }
  | {
      readonly ok: true;
      readonly reservationId: string;
      readonly guestId: string;
    };

export interface WalkInInput {
  /** Существующий гость текущего тенанта (взаимоисключимо с newGuest). */
  readonly guestId?: string;
  /** Атрибуты нового гостя (Req 7) — если guestId не задан. */
  readonly newGuest?: RawGuestInput;
  readonly roomId?: unknown;
  readonly checkOutDate?: unknown;
  readonly guestsCount?: unknown;
  /** Явное подтверждение заселения в неготовый номер (Req 16.4). */
  readonly confirmHousekeeping?: boolean;
}

const READY_HK_STATUSES = ["CLEAN", "INSPECTED"] as const;

function fail(
  formError: ReservationErrorKey,
  extra?: { needsHousekeepingConfirm?: boolean },
): WalkInResult {
  return {
    ok: false,
    fieldErrors: {},
    formError,
    ...(extra ?? {}),
  };
}

export async function walkIn(input: WalkInInput): Promise<WalkInResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  // checkIn = сегодня в TZ тенанта (Req 16.2).
  const checkInIso = todayIsoInTimezone(tenant.timezone);
  const checkOutIso =
    typeof input.checkOutDate === "string" ? input.checkOutDate : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkOutIso)) {
    return fail("errors.reservation.dateInvalid");
  }
  // Req 16.5: дата выезда строго больше даты заезда.
  if (nightsBetween(checkInIso, checkOutIso) <= 0) {
    return fail("errors.reservation.dateRangeInvalid");
  }

  const roomId = typeof input.roomId === "string" ? input.roomId : "";
  if (!/^[0-9a-fA-F-]{36}$/.test(roomId)) {
    return fail("errors.reservation.roomInvalid");
  }

  let guestsCount: number;
  {
    const raw = input.guestsCount;
    const n = typeof raw === "string" ? Number(raw.trim()) : raw;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 10) {
      return fail("errors.reservation.guestsCountInvalid");
    }
    guestsCount = n;
  }

  // Если задан новый гость — валидируем его атрибуты по Req 7 (Req 16.6)
  // ДО транзакции, чтобы вернуть точную ошибку без побочных эффектов.
  const usingExistingGuest =
    typeof input.guestId === "string" && input.guestId.length > 0;
  let newGuestData: {
    lastName: string;
    firstName: string;
    middleName?: string;
    dateOfBirth?: string;
    documentType?: string;
    documentNumber?: string;
    citizenship?: string;
    phone?: string;
    email?: string;
  } | null = null;

  if (!usingExistingGuest) {
    if (!input.newGuest) {
      return fail("errors.reservation.guestInvalid");
    }
    const todayIso = todayIsoInTimezone(tenant.timezone);
    const schema = makeCreateGuestSchema({ todayIso });
    const parsed = schema.safeParse(shapeGuestInput(input.newGuest));
    if (!parsed.success) {
      // Req 16.6: невалидный гость → отказ без создания. Возвращаем
      // обобщённую ошибку гостя (детальные поля — в UI формы гостя).
      return fail("errors.reservation.guestInvalid");
    }
    newGuestData = parsed.data;
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      // Room активен, тенантский; берём housekeeping + capacity.
      const room = await tx.room.findFirst({
        where: { id: roomId, tenantId: tenant.id, deletedAt: null },
        select: {
          id: true,
          housekeepingStatus: true,
          roomType: { select: { baseCapacity: true } },
        },
      });
      if (!room) {
        return fail("errors.reservation.roomNotFound");
      }
      // Req 16.5: OUT_OF_ORDER → жёсткий отказ.
      if (room.housekeepingStatus === "OUT_OF_ORDER") {
        return fail("errors.reservation.roomOutOfOrder");
      }
      // Req 16.5: capacity.
      if (guestsCount > room.roomType.baseCapacity) {
        return fail("errors.reservation.guestsExceedCapacity");
      }
      // Req 16.4: не CLEAN/INSPECTED → требуем явного подтверждения.
      if (
        !(READY_HK_STATUSES as readonly string[]).includes(
          room.housekeepingStatus,
        ) &&
        !input.confirmHousekeeping
      ) {
        return fail("errors.reservation.housekeepingNotReady", {
          needsHousekeepingConfirm: true,
        });
      }

      // Guest: существующий или новый (Req 16.2).
      let guestId: string;
      if (usingExistingGuest) {
        const guest = await tx.guest.findFirst({
          where: {
            id: input.guestId!,
            tenantId: tenant.id,
            isAnonymized: false,
          },
          select: { id: true },
        });
        if (!guest) {
          return fail("errors.reservation.guestNotFound");
        }
        guestId = guest.id;
      } else {
        const g = newGuestData!;
        const created = await tx.guest.create({
          data: {
            tenantId: tenant.id,
            lastName: g.lastName,
            firstName: g.firstName,
            middleName: g.middleName ?? null,
            dateOfBirth: g.dateOfBirth
              ? guestIsoDateToUtcDate(g.dateOfBirth)
              : null,
            documentType: g.documentType ?? null,
            documentNumber: g.documentNumber ?? null,
            citizenship: g.citizenship ?? null,
            phone: g.phone ?? null,
            email: g.email ?? null,
          },
          select: { id: true },
        });
        guestId = created.id;
      }

      // Reservation сразу в CHECKED_IN (Req 16.3). Пересечение ловит
      // EXCLUDE constraint (Req 16.5) → 23P01.
      const reservation = await tx.reservation.create({
        data: {
          tenantId: tenant.id,
          roomId,
          guestId,
          checkInDate: isoDateToUtcDate(checkInIso),
          checkOutDate: isoDateToUtcDate(checkOutIso),
          guestsCount,
          status: "CHECKED_IN",
          bookingSource: "WALK_IN",
          totalAmount: "0.00",
          needsManualPricing: true,
          checkedInAt: new Date(),
        },
        select: { id: true },
      });

      await tx.folio.create({
        data: {
          tenantId: tenant.id,
          reservationId: reservation.id,
          state: "OPEN",
        },
      });

      // Req 16.7: ChangeLog CREATE + CHECK_IN.
      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: reservation.id,
        userId: session.userId,
        changeType: "CREATE",
        payload: { bookingSource: "WALK_IN", status: "CHECKED_IN" },
      });
      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: reservation.id,
        userId: session.userId,
        changeType: "CHECK_IN",
        payload: { walkIn: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_WALK_IN",
          entityType: "Reservation",
          entityId: reservation.id,
          outcome: "SUCCESS",
          payload: {
            roomId,
            guestId,
            checkInDate: checkInIso,
            checkOutDate: checkOutIso,
          },
        },
      });

      return {
        ok: true as const,
        reservationId: reservation.id,
        guestId,
      };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/grid`);
    }
    return result;
  } catch (err) {
    if (isReservationOverlapError(err)) {
      return fail("errors.reservation.overlap");
    }
    console.error("[reservation:walkIn] failed", err);
    return fail("errors.reservation.unknown");
  }
}
