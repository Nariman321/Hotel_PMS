"use server";

import { prisma, withTenant } from "@hotel-pms/db";
import { type Locale } from "@hotel-pms/shared";
import { headers } from "next/headers";

import { pickLocalizedName } from "@/app/[hotelSlug]/_components/localized-name";
import { checkRateLimit } from "@/lib/rate-limit";
import { withLatency } from "@/lib/observability";
import { verifyTurnstile } from "@/lib/turnstile";
import { type PricingRatePlan } from "@/app/[hotelSlug]/reservations/pricing";

import {
  computeRoomTypeAvailability,
  type AvailabilityReservation,
  type AvailabilityRoom,
} from "./availability";
import {
  bookingSearchSchema,
  firstSearchErrorKey,
  type BookingSearchErrorKey,
} from "./search-validation";

/**
 * Hotel PMS — публичный Server Action поиска доступности Booking_Engine
 * (tasks 8.2, 8.3, 8.4; Req 17.6–17.10, 17.22).
 *
 * Возвращает ТОЛЬКО агрегированную информацию по Room_Type (название/
 * описание на локали, вместимость, тип кровати, цена, доступность) —
 * без PII других броней/гостей (Req 17.22). Тенант резолвится по slug.
 */

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;

/** Извлекает клиентский IP из заголовков прокси (best-effort). */
function clientIp(): string {
  const h = headers();
  const fwd = h.get("x-forwarded-for");
  if (fwd) {
    const first = fwd.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }
  return h.get("x-real-ip") ?? "unknown";
}

export interface SearchResultRoomType {
  readonly roomTypeId: string;
  readonly name: string;
  readonly description: string;
  readonly baseCapacity: number;
  readonly bedType: string;
  readonly totalPrice: string;
  readonly freeRoomCount: number;
}

export type BookingSearchActionResult =
  | {
      readonly ok: true;
      readonly results: readonly SearchResultRoomType[];
      readonly checkInDate: string;
      readonly checkOutDate: string;
      readonly guests: number;
      readonly rooms: number;
    }
  | { readonly ok: false; readonly error: BookingSearchErrorKey };

export interface BookingSearchActionInput {
  readonly hotelSlug: string;
  readonly locale: Locale;
  readonly checkInDate: string;
  readonly checkOutDate: string;
  readonly guests: number;
  readonly rooms: number;
  /** Cloudflare Turnstile токен (Bot_Challenge, Req 17.32). */
  readonly turnstileToken?: string | null;
}

export async function searchAvailability(
  input: BookingSearchActionInput,
): Promise<BookingSearchActionResult> {
  return withLatency("booking_engine_search", () =>
    searchAvailabilityImpl(input),
  );
}

async function searchAvailabilityImpl(
  input: BookingSearchActionInput,
): Promise<BookingSearchActionResult> {
  if (!SLUG_REGEX.test(input.hotelSlug)) {
    return { ok: false, error: "errors.booking.unknown" };
  }

  // Req 17.23, 17.24: rate-limit 60 запросов/60с на IP.
  const ip = clientIp();
  const rl = await checkRateLimit("BOOKING_ENGINE_IP", `ip:${ip}`, 60);
  if (!rl.allowed) {
    return { ok: false, error: "errors.booking.rateLimited" };
  }

  // Req 17.32, 17.33: серверная проверка Bot_Challenge (no-op без ключей).
  const challenge = await verifyTurnstile(input.turnstileToken, ip);
  if (!challenge.ok) {
    return { ok: false, error: "errors.booking.botChallenge" };
  }

  const tenant = await prisma.tenant.findUnique({
    where: { slug: input.hotelSlug },
    select: { id: true, bookingEngineEnabled: true },
  });
  if (!tenant || !tenant.bookingEngineEnabled) {
    return { ok: false, error: "errors.booking.unknown" };
  }

  const parsed = bookingSearchSchema.safeParse({
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    guests: input.guests,
    rooms: input.rooms,
  });
  if (!parsed.success) {
    return { ok: false, error: firstSearchErrorKey(parsed.error) };
  }
  const {
    checkInDate,
    checkOutDate,
    guests,
    rooms: roomsRequested,
  } = parsed.data;

  const data = await withTenant(tenant.id, async (tx) => {
    const roomTypes = await tx.roomType.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      select: {
        id: true,
        code: true,
        baseCapacity: true,
        bedType: true,
        translations: {
          select: { locale: true, name: true, description: true },
        },
      },
    });
    const allRooms = await tx.room.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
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
        status: { in: ["BOOKED", "CHECKED_IN", "CHECKED_OUT", "PROVISIONAL"] },
      },
      select: {
        roomId: true,
        status: true,
        checkInDate: true,
        checkOutDate: true,
      },
    });
    const ratePlans = await tx.ratePlan.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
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
    return { roomTypes, allRooms, reservations, ratePlans };
  });

  const availRooms: AvailabilityRoom[] = data.allRooms.map((r) => ({
    id: r.id,
    number: r.number,
    roomTypeId: r.roomTypeId,
    housekeepingStatus: r.housekeepingStatus,
  }));
  const availReservations: AvailabilityReservation[] = data.reservations.map(
    (r) => ({
      roomId: r.roomId,
      status: r.status,
      checkInIso: r.checkInDate.toISOString().slice(0, 10),
      checkOutIso: r.checkOutDate.toISOString().slice(0, 10),
    }),
  );

  const results: SearchResultRoomType[] = [];
  for (const rt of data.roomTypes) {
    const pricingPlans: PricingRatePlan[] = data.ratePlans
      .filter((p) => p.roomTypeId === rt.id)
      .map((p) => ({
        id: p.id,
        roomTypeId: p.roomTypeId,
        validFromIso: p.validFrom.toISOString().slice(0, 10),
        validToIso: p.validTo.toISOString().slice(0, 10),
        pricePerNight: p.pricePerNight,
        createdAt: p.createdAt,
        deletedAt: p.deletedAt,
      }));
    const availability = computeRoomTypeAvailability({
      roomTypeId: rt.id,
      rooms: availRooms,
      reservations: availReservations,
      ratePlans: pricingPlans,
      checkInIso: checkInDate,
      checkOutIso: checkOutDate,
      roomsRequested,
    });
    // Req 17.8/17.10: показываем только доступные Room_Type.
    if (!availability.available) {
      continue;
    }
    const translations = rt.translations;
    results.push({
      roomTypeId: rt.id,
      name: pickLocalizedName(translations, input.locale, rt.code),
      description:
        translations.find((t) => t.locale === input.locale)?.description ??
        translations.find((t) => t.locale === "ru")?.description ??
        "",
      baseCapacity: rt.baseCapacity,
      bedType: rt.bedType,
      totalPrice: availability.totalPrice,
      freeRoomCount: availability.freeRoomCount,
    });
  }

  return {
    ok: true,
    results,
    checkInDate,
    checkOutDate,
    guests,
    rooms: roomsRequested,
  };
}
