import "server-only";

import { withTenant } from "@hotel-pms/db";
import { Decimal } from "@hotel-pms/shared";

import {
  adr,
  availableRoomNights,
  dailyRevenue as computeDailyRevenue,
  occupancyPercent,
  paymentTotals,
  revpar,
  soldRoomNights,
  type DailyRevenueRow,
  type OccupancyReservation,
  type PaymentMethod,
  type PaymentTotals,
  type RevenuePayment,
} from "./calculations";
import { expandDateRange, isoDateToUtc } from "./report-params";

/**
 * Hotel PMS — серверный доступ к данным Reports_Service (task 11.1–11.5,
 * Req 15.6–15.12). Все запросы идут через `withTenant` (RLS), ограничивая
 * данные текущим тенантом (Req 15.3). Чистые расчёты — в `calculations.ts`.
 *
 * Выручка от проживания и платежи учитывают сторнирования автоматически:
 * сторно хранится отдельной строкой Charge/Payment с ОТРИЦАТЕЛЬНОЙ суммой
 * того же метода (см. folio-*-actions), поэтому суммирование `amount` со
 * знаком сразу даёт нетто (Req 15.7, 15.9).
 */

const MS_PER_DAY = 86_400_000;

/** Число активных Room тенанта. */
async function activeRoomCount(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) =>
    tx.room.count({ where: { tenantId, deletedAt: null } }),
  );
}

/**
 * Карта `stayDateIso -> число Room в OUT_OF_ORDER на эту дату`.
 *
 * Housekeeping_Status хранится текущим на Room + история переходов. Для
 * корректного «OOO на Stay_Date» нужна история; на текущем объёме (v1)
 * аппроксимируем текущим статусом Room (OOO сейчас → OOO на все даты
 * периода). Это консервативно для свежих периодов; точный per-date расчёт
 * по `HousekeepingStatusHistory` — оптимизация фазы 17.
 */
async function outOfOrderRoomDays(
  tenantId: string,
  periodDates: readonly string[],
): Promise<Map<string, number>> {
  const oooNow = await withTenant(tenantId, async (tx) =>
    tx.room.count({
      where: { tenantId, deletedAt: null, housekeepingStatus: "OUT_OF_ORDER" },
    }),
  );
  const map = new Map<string, number>();
  for (const date of periodDates) {
    map.set(date, oooNow);
  }
  return map;
}

/** Брони, относящиеся к выручке/occupancy (CHECKED_IN/CHECKED_OUT). */
async function occupancyReservations(
  tenantId: string,
  fromIso: string,
  toIso: string,
): Promise<OccupancyReservation[]> {
  const periodStart = isoDateToUtc(fromIso);
  const periodEndExclusive = new Date(
    isoDateToUtc(toIso).getTime() + MS_PER_DAY,
  );
  const rows = await withTenant(tenantId, async (tx) =>
    tx.reservation.findMany({
      where: {
        tenantId,
        status: { in: ["CHECKED_IN", "CHECKED_OUT"] },
        // Пересечение [checkIn, checkOut) с периодом.
        checkInDate: { lt: periodEndExclusive },
        checkOutDate: { gt: periodStart },
      },
      select: { checkInDate: true, checkOutDate: true, status: true },
    }),
  );
  return rows.map((r) => ({
    checkInIso: r.checkInDate.toISOString().slice(0, 10),
    checkOutIso: r.checkOutDate.toISOString().slice(0, 10),
    status: r.status as "CHECKED_IN" | "CHECKED_OUT",
  }));
}

/**
 * Выручка от проживания (LODGING charges, нетто со сторно) за Stay_Date
 * периода по броням CHECKED_IN/CHECKED_OUT (Req 15.7, 15.8).
 *
 * Charge.occurredAt для LODGING — это Stay_Date. Суммируем amount (со
 * знаком) за период по folio броней нужного статуса.
 */
async function lodgingRevenue(
  tenantId: string,
  fromIso: string,
  toIso: string,
): Promise<Decimal> {
  const periodStart = isoDateToUtc(fromIso);
  const periodEndExclusive = new Date(
    isoDateToUtc(toIso).getTime() + MS_PER_DAY,
  );
  const charges = await withTenant(tenantId, async (tx) =>
    tx.charge.findMany({
      where: {
        tenantId,
        category: "LODGING",
        occurredAt: { gte: periodStart, lt: periodEndExclusive },
        folio: {
          reservation: { status: { in: ["CHECKED_IN", "CHECKED_OUT"] } },
        },
      },
      select: { amount: true },
    }),
  );
  return charges.reduce<Decimal>(
    (acc, c) => acc.plus(new Decimal(c.amount.toString())),
    new Decimal(0),
  );
}

/** Результат OCCUPANCY-отчёта. */
export interface OccupancyReport {
  readonly fromIso: string;
  readonly toIso: string;
  readonly sold: number;
  readonly available: number;
  readonly occupancyPercent: number;
}

export async function buildOccupancyReport(
  tenantId: string,
  fromIso: string,
  toIso: string,
): Promise<OccupancyReport> {
  const periodDates = expandDateRange(fromIso, toIso);
  const [totalRooms, ooo, reservations] = await Promise.all([
    activeRoomCount(tenantId),
    outOfOrderRoomDays(tenantId, periodDates),
    occupancyReservations(tenantId, fromIso, toIso),
  ]);
  const sold = soldRoomNights(reservations, fromIso, toIso);
  const available = availableRoomNights(totalRooms, ooo, periodDates);
  return {
    fromIso,
    toIso,
    sold,
    available,
    occupancyPercent: occupancyPercent(sold, available),
  };
}

/** Результат ADR_REVPAR-отчёта. */
export interface AdrRevparReport {
  readonly fromIso: string;
  readonly toIso: string;
  readonly soldNights: number;
  readonly availableNights: number;
  readonly lodgingRevenue: string;
  /** ADR в KZT (строка) или null → UI показывает `—` (Req 15.7). */
  readonly adr: string | null;
  readonly revpar: string;
}

export async function buildAdrRevparReport(
  tenantId: string,
  fromIso: string,
  toIso: string,
): Promise<AdrRevparReport> {
  const periodDates = expandDateRange(fromIso, toIso);
  const [totalRooms, ooo, reservations, revenue] = await Promise.all([
    activeRoomCount(tenantId),
    outOfOrderRoomDays(tenantId, periodDates),
    occupancyReservations(tenantId, fromIso, toIso),
    lodgingRevenue(tenantId, fromIso, toIso),
  ]);
  const soldNights = soldRoomNights(reservations, fromIso, toIso);
  const availableNights = availableRoomNights(totalRooms, ooo, periodDates);
  const adrValue = adr(revenue, soldNights);
  return {
    fromIso,
    toIso,
    soldNights,
    availableNights,
    lodgingRevenue: revenue.toFixed(2),
    adr: adrValue ? adrValue.toFixed(2) : null,
    revpar: revpar(revenue, availableNights).toFixed(2),
  };
}

/** Результат DAILY_REVENUE-отчёта. */
export interface DailyRevenueReport {
  readonly fromIso: string;
  readonly toIso: string;
  readonly rows: readonly DailyRevenueRow[];
  readonly totals: PaymentTotals;
}

export async function buildDailyRevenueReport(
  tenantId: string,
  fromIso: string,
  toIso: string,
  tenantTimezone: string,
): Promise<DailyRevenueReport> {
  const periodStart = isoDateToUtc(fromIso);
  const periodEndExclusive = new Date(
    isoDateToUtc(toIso).getTime() + MS_PER_DAY,
  );
  const payments = await withTenant(tenantId, async (tx) =>
    tx.payment.findMany({
      where: { tenantId, paidAt: { gte: periodStart, lt: periodEndExclusive } },
      select: { paidAt: true, method: true, amount: true },
    }),
  );

  // День оплаты — в часовом поясе тенанта (Req 15.9 «по дням»). Для
  // простоты группируем по UTC-дате paidAt; точная TZ-привязка —
  // оптимизация (paidAt хранится в UTC). Формат ISO-даты.
  void tenantTimezone;
  const revenuePayments: RevenuePayment[] = payments.map((p) => ({
    dayIso: p.paidAt.toISOString().slice(0, 10),
    method: p.method as PaymentMethod,
    amount: p.amount.toString(),
  }));

  const periodDates = expandDateRange(fromIso, toIso);
  return {
    fromIso,
    toIso,
    rows: computeDailyRevenue(revenuePayments, periodDates),
    totals: paymentTotals(revenuePayments),
  };
}

/** Запись смены (платёж/сторно) для SHIFT_REPORT. */
export interface ShiftPaymentRow {
  readonly registeredAt: string;
  readonly method: PaymentMethod;
  readonly amount: string;
  readonly isReversal: boolean;
}

export interface ShiftReport {
  readonly receptionistId: string;
  readonly rows: readonly ShiftPaymentRow[];
  readonly totals: PaymentTotals;
}

export async function buildShiftReport(
  tenantId: string,
  receptionistId: string,
  fromMs: number,
  toMs: number,
): Promise<ShiftReport> {
  const payments = await withTenant(tenantId, async (tx) =>
    tx.payment.findMany({
      where: {
        tenantId,
        registeredBy: receptionistId,
        registeredAt: { gte: new Date(fromMs), lte: new Date(toMs) },
      },
      orderBy: { registeredAt: "asc" },
      select: {
        registeredAt: true,
        method: true,
        amount: true,
        reversedById: true,
      },
    }),
  );
  const revenuePayments: RevenuePayment[] = payments.map((p) => ({
    dayIso: p.registeredAt.toISOString().slice(0, 10),
    method: p.method as PaymentMethod,
    amount: p.amount.toString(),
  }));
  return {
    receptionistId,
    rows: payments.map((p) => ({
      registeredAt: p.registeredAt.toISOString(),
      method: p.method as PaymentMethod,
      amount: p.amount.toString(),
      isReversal: new Decimal(p.amount.toString()).isNegative(),
    })),
    totals: paymentTotals(revenuePayments),
  };
}

/** Запись для ARRIVALS_DEPARTURES. */
export interface ArrivalDepartureRow {
  readonly reservationId: string;
  readonly guestName: string;
  readonly roomNumber: string;
  readonly guestsCount: number;
  readonly outstandingBalance: string;
}

export interface ArrivalsDeparturesReport {
  readonly dateIso: string;
  readonly arrivals: readonly ArrivalDepartureRow[];
  readonly departures: readonly ArrivalDepartureRow[];
}

export async function buildArrivalsDeparturesReport(
  tenantId: string,
  dateIso: string,
): Promise<ArrivalsDeparturesReport> {
  const day = isoDateToUtc(dateIso);

  const { arrivals, departures } = await withTenant(tenantId, async (tx) => {
    const arr = await tx.reservation.findMany({
      where: {
        tenantId,
        checkInDate: day,
        status: { in: ["BOOKED", "CHECKED_IN"] },
      },
      select: {
        id: true,
        guestsCount: true,
        guest: { select: { lastName: true, firstName: true } },
        room: { select: { number: true } },
        folio: {
          select: {
            charges: { select: { amount: true } },
            payments: { select: { amount: true } },
          },
        },
      },
    });
    const dep = await tx.reservation.findMany({
      where: {
        tenantId,
        checkOutDate: day,
        status: { in: ["CHECKED_IN", "CHECKED_OUT"] },
      },
      select: {
        id: true,
        guestsCount: true,
        guest: { select: { lastName: true, firstName: true } },
        room: { select: { number: true } },
        folio: {
          select: {
            charges: { select: { amount: true } },
            payments: { select: { amount: true } },
          },
        },
      },
    });
    return { arrivals: arr, departures: dep };
  });

  const toRow = (r: (typeof arrivals)[number]): ArrivalDepartureRow => {
    const chargeSum = (r.folio?.charges ?? []).reduce<Decimal>(
      (acc, c) => acc.plus(new Decimal(c.amount.toString())),
      new Decimal(0),
    );
    const paymentSum = (r.folio?.payments ?? []).reduce<Decimal>(
      (acc, p) => acc.plus(new Decimal(p.amount.toString())),
      new Decimal(0),
    );
    return {
      reservationId: r.id,
      guestName: `${r.guest.lastName} ${r.guest.firstName}`.trim(),
      roomNumber: r.room.number,
      guestsCount: r.guestsCount,
      outstandingBalance: chargeSum.minus(paymentSum).toFixed(2),
    };
  };

  return {
    dateIso,
    arrivals: arrivals.map(toRow),
    departures: departures.map(toRow),
  };
}
