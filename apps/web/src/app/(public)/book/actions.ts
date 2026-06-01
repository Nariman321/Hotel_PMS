"use server";

import { createHash, randomBytes } from "node:crypto";

import { Prisma, prisma, withTenant, enqueueEmail } from "@hotel-pms/db";
import { todayIsoInTimezone, formatKzt } from "@hotel-pms/shared";
import { headers } from "next/headers";

import { checkRateLimit } from "@/lib/rate-limit";
import { withLatency } from "@/lib/observability";
import { verifyTurnstile } from "@/lib/turnstile";

import {
  isoDateToUtcDate,
  makeCreateGuestSchema,
  shapeGuestInput,
  type RawGuestInput,
} from "@/app/[hotelSlug]/guests/validation";
import { isReservationOverlapError } from "@/app/[hotelSlug]/reservations/overlap";
import { recordReservationChange } from "@/app/[hotelSlug]/reservations/change-log";
import {
  calculatePricing,
  type PricingRatePlan,
} from "@/app/[hotelSlug]/reservations/pricing";

import {
  computeRoomTypeAvailability,
  type AvailabilityReservation,
  type AvailabilityRoom,
} from "./availability";

/**
 * Hotel PMS — Server Actions Booking_Engine: submitBooking (tasks 8.6,
 * 8.7) и confirmReservationByToken (task 8.10).
 *
 * Публичные (без сессии). Тенант резолвится по `hotelSlug`. Tenant —
 * глобальная таблица; доменные операции — через `withTenant` (RLS).
 *
 * submitBooking (Req 17.13, 17.14, 17.15): атомарно подтянуть/создать
 * Guest (совпадение phone+email), выбрать Room с наименьшим номером,
 * создать PROVISIONAL Reservation (bookingSource=BOOKING_ENGINE), Folio,
 * рассчитать стоимость, сгенерировать confirmation token (256 бит, TTL
 * 30 мин, хранится SHA-256 хэш), поставить задачу EmailOutbox
 * BOOKING_CONFIRMATION. Доступность перепроверяется в транзакции; при
 * падении до нуля — отказ (Req 17.14). EXCLUDE constraint ловит гонку.
 *
 * confirmReservationByToken (Req 17.29, 17.30): PROVISIONAL → BOOKED,
 * фиксация CONFIRM в ChangeLog + AuditLog.
 */

const CONFIRM_TOKEN_TTL_MS = 30 * 60 * 1000;
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;

export type SubmitBookingResult =
  | {
      readonly ok: true;
      readonly reservationId: string;
      readonly confirmToken: string;
    }
  | { readonly ok: false; readonly error: SubmitBookingError };

export type SubmitBookingError =
  | "engine_disabled"
  | "tenant_not_found"
  | "guest_invalid"
  | "search_invalid"
  | "no_availability"
  | "rate_limited"
  | "bot_challenge"
  | "unknown";

export interface SubmitBookingInput {
  readonly hotelSlug: string;
  readonly roomTypeId: string;
  readonly checkInDate: string;
  readonly checkOutDate: string;
  readonly guestsCount: number;
  readonly roomsRequested: number;
  readonly guest: RawGuestInput;
  /** Cloudflare Turnstile токен (Bot_Challenge, Req 17.32). */
  readonly turnstileToken?: string | null;
}

/** Резолвит активный booking-тенант по slug. */
async function resolvePublicTenant(slug: string) {
  if (!SLUG_REGEX.test(slug)) {
    return null;
  }
  return prisma.tenant.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      timezone: true,
      bookingEngineEnabled: true,
    },
  });
}

export async function submitBooking(
  input: SubmitBookingInput,
): Promise<SubmitBookingResult> {
  return withLatency("booking_engine_submit", () => submitBookingImpl(input));
}

async function submitBookingImpl(
  input: SubmitBookingInput,
): Promise<SubmitBookingResult> {
  const tenant = await resolvePublicTenant(input.hotelSlug);
  if (!tenant) {
    return { ok: false, error: "tenant_not_found" };
  }
  // Req 17.23, 17.24: rate-limit 60 запросов/60с на IP (общий бакет с
  // поиском — попытки создания тоже учитываются).
  const fwd = headers().get("x-forwarded-for");
  const ip =
    (fwd?.split(",")[0]?.trim() || headers().get("x-real-ip")) ?? "unknown";
  const rl = await checkRateLimit("BOOKING_ENGINE_IP", `ip:${ip}`, 60);
  if (!rl.allowed) {
    return { ok: false, error: "rate_limited" };
  }
  // Req 17.32, 17.33: серверная проверка Bot_Challenge (no-op без ключей).
  const challenge = await verifyTurnstile(input.turnstileToken, ip);
  if (!challenge.ok) {
    return { ok: false, error: "bot_challenge" };
  }
  // Req 17.26–17.28: Booking_Engine должен быть включён.
  if (!tenant.bookingEngineEnabled) {
    return { ok: false, error: "engine_disabled" };
  }

  // Валидация данных гостя (Req 17.11, 17.12) — те же правила, что Req 7.
  const todayIso = todayIsoInTimezone(tenant.timezone);
  const guestSchema = makeCreateGuestSchema({ todayIso });
  const guestParsed = guestSchema.safeParse(shapeGuestInput(input.guest));
  if (!guestParsed.success) {
    return { ok: false, error: "guest_invalid" };
  }
  const g = guestParsed.data;

  // Базовая валидация диапазона/чисел.
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.checkInDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.checkOutDate) ||
    input.guestsCount < 1 ||
    input.guestsCount > 10 ||
    input.roomsRequested < 1 ||
    input.roomsRequested > 5
  ) {
    return { ok: false, error: "search_invalid" };
  }

  // Сырой токен подтверждения (256 бит). Хранится только SHA-256 хэш.
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      // Перепроверка доступности В транзакции (Req 17.14).
      const rooms = await tx.room.findMany({
        where: {
          tenantId: tenant.id,
          roomTypeId: input.roomTypeId,
          deletedAt: null,
        },
        select: {
          id: true,
          number: true,
          roomTypeId: true,
          housekeepingStatus: true,
        },
      });
      const reservations = await tx.reservation.findMany({
        where: {
          tenantId: tenant.id,
          roomId: { in: rooms.map((r) => r.id) },
          status: {
            in: ["BOOKED", "CHECKED_IN", "CHECKED_OUT", "PROVISIONAL"],
          },
        },
        select: {
          roomId: true,
          status: true,
          checkInDate: true,
          checkOutDate: true,
        },
      });
      const ratePlanRecords = await tx.ratePlan.findMany({
        where: {
          tenantId: tenant.id,
          roomTypeId: input.roomTypeId,
          deletedAt: null,
        },
        select: {
          id: true,
          roomTypeId: true,
          validFrom: true,
          validTo: true,
          pricePerNight: true,
          createdAt: true,
          deletedAt: true,
        },
      });

      const availRooms: AvailabilityRoom[] = rooms.map((r) => ({
        id: r.id,
        number: r.number,
        roomTypeId: r.roomTypeId,
        housekeepingStatus: r.housekeepingStatus,
      }));
      const availReservations: AvailabilityReservation[] = reservations.map(
        (r) => ({
          roomId: r.roomId,
          status: r.status,
          checkInIso: r.checkInDate.toISOString().slice(0, 10),
          checkOutIso: r.checkOutDate.toISOString().slice(0, 10),
        }),
      );
      const pricingPlans: PricingRatePlan[] = ratePlanRecords.map((p) => ({
        id: p.id,
        roomTypeId: p.roomTypeId,
        validFromIso: p.validFrom.toISOString().slice(0, 10),
        validToIso: p.validTo.toISOString().slice(0, 10),
        pricePerNight: p.pricePerNight,
        createdAt: p.createdAt,
        deletedAt: p.deletedAt,
      }));

      const availability = computeRoomTypeAvailability({
        roomTypeId: input.roomTypeId,
        rooms: availRooms,
        reservations: availReservations,
        ratePlans: pricingPlans,
        checkInIso: input.checkInDate,
        checkOutIso: input.checkOutDate,
        roomsRequested: input.roomsRequested,
      });
      if (!availability.available) {
        return { ok: false as const, error: "no_availability" as const };
      }

      // Детерминированный выбор: Room с наименьшим номером (Req 17.13).
      const chosenRoom = availability.freeRoomsSortedByNumber[0]!;

      // Pricing (Req 17.13).
      const pricing = calculatePricing({
        roomTypeId: input.roomTypeId,
        checkInIso: input.checkInDate,
        checkOutIso: input.checkOutDate,
        ratePlans: pricingPlans,
      });

      // Guest: подтянуть по совпадению phone+email или создать (Req 17.13).
      let guestId: string | null = null;
      if (g.phone && g.email) {
        const existing = await tx.guest.findFirst({
          where: {
            tenantId: tenant.id,
            phone: g.phone,
            email: g.email,
            isAnonymized: false,
          },
          select: { id: true },
        });
        guestId = existing?.id ?? null;
      }
      if (!guestId) {
        const created = await tx.guest.create({
          data: {
            tenantId: tenant.id,
            lastName: g.lastName,
            firstName: g.firstName,
            middleName: g.middleName ?? null,
            dateOfBirth: g.dateOfBirth ? isoDateToUtcDate(g.dateOfBirth) : null,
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

      // PROVISIONAL Reservation (Req 17.13, 5.13).
      const reservation = await tx.reservation.create({
        data: {
          tenantId: tenant.id,
          roomId: chosenRoom.id,
          guestId,
          checkInDate: isoDateToUtcDate(input.checkInDate),
          checkOutDate: isoDateToUtcDate(input.checkOutDate),
          guestsCount: input.guestsCount,
          status: "PROVISIONAL",
          bookingSource: "BOOKING_ENGINE",
          totalAmount: pricing.total,
          needsManualPricing: pricing.needsManualPricing,
          provisionalUntil: new Date(Date.now() + CONFIRM_TOKEN_TTL_MS),
          confirmationTokenHash: tokenHash,
        },
        select: { id: true },
      });

      const folio = await tx.folio.create({
        data: {
          tenantId: tenant.id,
          reservationId: reservation.id,
          state: "OPEN",
        },
        select: { id: true },
      });

      if (pricing.lodgingCharges.length > 0) {
        await tx.charge.createMany({
          data: pricing.lodgingCharges.map((c) => ({
            tenantId: tenant.id,
            folioId: folio.id,
            category: "LODGING" as const,
            title: "Проживание",
            amount: c.amount,
            occurredAt: isoDateToUtcDate(c.stayDateIso),
            createdBy: null,
          })),
        });
      }

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: reservation.id,
        userId: null,
        changeType: "CREATE",
        payload: { bookingSource: "BOOKING_ENGINE", status: "PROVISIONAL" },
      });

      // EmailOutbox: задача BOOKING_CONFIRMATION (Req 17.13, 19.x).
      // Транзакционный outbox через общий helper (task 10.1, Req 19.6).
      // Метаданные письма (Req 19.10): локализованное имя Room_Type и
      // отформатированный итог в KZT.
      const roomTypeName = await (async (): Promise<string> => {
        const rt = await tx.roomType.findFirst({
          where: { id: input.roomTypeId, tenantId: tenant.id },
          select: {
            code: true,
            translations: { select: { locale: true, name: true } },
          },
        });
        if (!rt) {
          return "";
        }
        const byLocale = (l: string): string | undefined =>
          rt.translations.find((t) => t.locale === l)?.name;
        return byLocale("ru") ?? rt.translations[0]?.name ?? rt.code;
      })();

      await enqueueEmail(tx, {
        tenantId: tenant.id,
        type: "BOOKING_CONFIRMATION",
        recipientEmail: g.email ?? "",
        language: "ru",
        relatedEntityId: reservation.id,
        payload: {
          reservationId: reservation.id,
          confirmPath: `/book/${tenant.slug}/confirm/${rawToken}`,
          checkInDate: input.checkInDate,
          checkOutDate: input.checkOutDate,
          roomTypeName,
          total: pricing.total.toString(),
          totalText: `${formatKzt(pricing.total)} ₸`,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: null,
          eventType: "RESERVATION_CREATE",
          entityType: "Reservation",
          entityId: reservation.id,
          outcome: "SUCCESS",
          payload: { bookingSource: "BOOKING_ENGINE", roomId: chosenRoom.id },
        },
      });

      return { ok: true as const, reservationId: reservation.id };
    });

    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    return {
      ok: true,
      reservationId: result.reservationId,
      confirmToken: rawToken,
    };
  } catch (err) {
    if (isReservationOverlapError(err)) {
      // Гонка доступности (Req 17.14): слот занят между поиском и сабмитом.
      return { ok: false, error: "no_availability" };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      console.error("[booking:submit] prisma error", err.code);
    } else {
      console.error("[booking:submit] failed", err);
    }
    return { ok: false, error: "unknown" };
  }
}

// =========================================================================
// confirmReservationByToken (task 8.10, Req 17.29, 17.30)
// =========================================================================

export type ConfirmResult =
  | { readonly ok: true; readonly reservationId: string }
  | {
      readonly ok: false;
      readonly error: "invalid_or_expired" | "tenant_not_found" | "unknown";
    };

export async function confirmReservationByToken(
  hotelSlug: string,
  rawToken: string,
): Promise<ConfirmResult> {
  const tenant = await resolvePublicTenant(hotelSlug);
  if (!tenant) {
    return { ok: false, error: "tenant_not_found" };
  }
  if (typeof rawToken !== "string" || rawToken.length < 32) {
    return { ok: false, error: "invalid_or_expired" };
  }
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const reservation = await tx.reservation.findFirst({
        where: {
          tenantId: tenant.id,
          confirmationTokenHash: tokenHash,
          status: "PROVISIONAL",
        },
        select: { id: true, provisionalUntil: true },
      });
      if (!reservation) {
        return { ok: false as const, error: "invalid_or_expired" as const };
      }
      // TTL 30 минут (Req 17.13, 17.31).
      if (
        reservation.provisionalUntil &&
        reservation.provisionalUntil.getTime() < Date.now()
      ) {
        return { ok: false as const, error: "invalid_or_expired" as const };
      }

      await tx.reservation.update({
        where: { id: reservation.id },
        data: {
          status: "BOOKED",
          confirmedAt: new Date(),
          provisionalUntil: null,
          confirmationTokenHash: null,
        },
      });
      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: reservation.id,
        userId: null,
        changeType: "CONFIRM",
        payload: {},
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: null,
          eventType: "RESERVATION_CONFIRM",
          entityType: "Reservation",
          entityId: reservation.id,
          outcome: "SUCCESS",
          payload: {},
        },
      });
      return { ok: true as const, reservationId: reservation.id };
    });

    return result;
  } catch (err) {
    console.error("[booking:confirm] failed", err);
    return { ok: false, error: "unknown" };
  }
}
