import {
  calculatePricing,
  type PricingRatePlan,
} from "@/app/[hotelSlug]/reservations/pricing";

/**
 * Hotel PMS — чистая логика доступности Booking_Engine (task 8.3, Req
 * 17.8, 17.10).
 *
 * Без Prisma/Next.js: по набору Room, их занятости и Rate_Plan считает,
 * доступен ли Room_Type на весь запрошенный диапазон для нужного числа
 * номеров. Выделено для детерминированного юнит-тестирования.
 *
 * Доступность Room_Type (Req 17.8): одновременно
 *   1. на КАЖДУЮ Stay_Date диапазона есть применимый Rate_Plan (через
 *      `calculatePricing` → !needsManualPricing);
 *   2. число Room этого типа БЕЗ пересекающегося Reservation в статусе
 *      `BOOKED|CHECKED_IN|CHECKED_OUT|PROVISIONAL` и НЕ `OUT_OF_ORDER`
 *      ≥ запрошенного числа номеров.
 *
 * Пересечение интервалов — полуоткрыто `[checkIn, checkOut)` (Req 5.3):
 * брони A и B на одном Room конфликтуют, если `A.in < B.out && B.in <
 * A.out`. CHECKED_OUT тоже блокирует слот по Req 17.8 (в отличие от
 * Booking_Grid, где она показывается, но не мешает админу).
 */

const MS_PER_DAY = 86_400_000;

function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** Статусы, блокирующие слот Room для Booking_Engine (Req 17.8). */
export const BLOCKING_STATUSES = [
  "BOOKED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "PROVISIONAL",
] as const;

/** Room в форме, достаточной для подсчёта доступности. */
export interface AvailabilityRoom {
  readonly id: string;
  readonly number: string;
  readonly roomTypeId: string;
  readonly housekeepingStatus: string;
}

/** Существующее бронирование (для проверки пересечений). */
export interface AvailabilityReservation {
  readonly roomId: string;
  readonly status: string;
  readonly checkInIso: string;
  readonly checkOutIso: string;
}

/** Пересекается ли `[aIn,aOut)` с `[bIn,bOut)`. */
export function rangesOverlap(
  aInIso: string,
  aOutIso: string,
  bInIso: string,
  bOutIso: string,
): boolean {
  const aIn = isoToUtcMs(aInIso);
  const aOut = isoToUtcMs(aOutIso);
  const bIn = isoToUtcMs(bInIso);
  const bOut = isoToUtcMs(bOutIso);
  return aIn < bOut && bIn < aOut;
}

/**
 * Множество roomId, у которых есть блокирующее пересечение с запрошенным
 * диапазоном.
 */
export function blockedRoomIds(
  reservations: readonly AvailabilityReservation[],
  checkInIso: string,
  checkOutIso: string,
): Set<string> {
  const blocked = new Set<string>();
  for (const r of reservations) {
    if (!(BLOCKING_STATUSES as readonly string[]).includes(r.status)) {
      continue;
    }
    if (rangesOverlap(checkInIso, checkOutIso, r.checkInIso, r.checkOutIso)) {
      blocked.add(r.roomId);
    }
  }
  return blocked;
}

/** Результат подсчёта доступности по одному Room_Type. */
export interface RoomTypeAvailability {
  readonly available: boolean;
  /** Число свободных Room этого типа на весь диапазон. */
  readonly freeRoomCount: number;
  /** Итоговая цена за диапазон (`.toFixed(2)`), если есть тарифы. */
  readonly totalPrice: string;
  /** true, если хотя бы на одну Stay_Date нет тарифа (Req 17.10). */
  readonly missingRatePlan: boolean;
  /** Свободные Room, отсортированные по номеру (для детерминированного
   * выбора «наименьший номер», Req 17.13). */
  readonly freeRoomsSortedByNumber: readonly AvailabilityRoom[];
}

/**
 * Считает доступность одного Room_Type на диапазон для `roomsRequested`
 * номеров (Req 17.8, 17.10).
 */
export function computeRoomTypeAvailability(args: {
  readonly roomTypeId: string;
  readonly rooms: readonly AvailabilityRoom[];
  readonly reservations: readonly AvailabilityReservation[];
  readonly ratePlans: readonly PricingRatePlan[];
  readonly checkInIso: string;
  readonly checkOutIso: string;
  readonly roomsRequested: number;
}): RoomTypeAvailability {
  // 1. Тарифы на каждую Stay_Date (Req 17.10).
  const pricing = calculatePricing({
    roomTypeId: args.roomTypeId,
    checkInIso: args.checkInIso,
    checkOutIso: args.checkOutIso,
    ratePlans: args.ratePlans,
  });
  if (pricing.needsManualPricing) {
    return {
      available: false,
      freeRoomCount: 0,
      totalPrice: "0.00",
      missingRatePlan: true,
      freeRoomsSortedByNumber: [],
    };
  }

  // 2. Свободные Room этого типа (не OUT_OF_ORDER, без пересечений).
  const blocked = blockedRoomIds(
    args.reservations,
    args.checkInIso,
    args.checkOutIso,
  );
  const freeRooms = args.rooms
    .filter(
      (room) =>
        room.roomTypeId === args.roomTypeId &&
        room.housekeepingStatus !== "OUT_OF_ORDER" &&
        !blocked.has(room.id),
    )
    .slice()
    .sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));

  return {
    available: freeRooms.length >= args.roomsRequested,
    freeRoomCount: freeRooms.length,
    totalPrice: pricing.total,
    missingRatePlan: false,
    freeRoomsSortedByNumber: freeRooms,
  };
}
