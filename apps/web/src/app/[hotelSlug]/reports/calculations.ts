/**
 * Hotel PMS — чистые расчёты Reports_Service (task 11.1–11.3, Req 15.6,
 * 15.7, 15.8, 15.9).
 *
 * Без Prisma/Next.js: функции принимают уже выбранные из БД примитивы и
 * считают KPI детерминированно. Денежные суммы — через `decimal.js` с
 * банковским округлением (`toKzt`). Покрыто unit-тестами.
 *
 * Термины:
 *   - номеро-ночь (room-night) — одна занятая Stay_Date одной Room;
 *   - доступные номеро-ночи — сумма по дням периода числа Room тенанта,
 *     не находящихся в `OUT_OF_ORDER` на эту Stay_Date (Req 15.6, 15.8);
 *   - проданные номеро-ночи — занятые Reservation в `CHECKED_IN`/
 *     `CHECKED_OUT` (Req 15.6, 15.7).
 */

import { Decimal, toKzt } from "@hotel-pms/shared";

/** Полу-открытый интервал брони `[checkIn, checkOut)` в ISO-датах. */
export interface OccupancyReservation {
  readonly checkInIso: string;
  readonly checkOutIso: string;
  /** Только `CHECKED_IN` / `CHECKED_OUT` участвуют в выручке/occupancy. */
  readonly status: "CHECKED_IN" | "CHECKED_OUT";
}

const MS_PER_DAY = 86_400_000;

function isoToUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Число проданных номеро-ночей за период `[fromIso, toIso]` (включительно
 * по Stay_Date). Stay_Date брони — полу-открытый `[checkIn, checkOut)`;
 * учитываем пересечение с периодом. Каждая Reservation вносит число своих
 * Stay_Date, попавших в период.
 */
export function soldRoomNights(
  reservations: readonly OccupancyReservation[],
  fromIso: string,
  toIso: string,
): number {
  const periodStart = isoToUtc(fromIso);
  const periodEndExclusive = isoToUtc(toIso) + MS_PER_DAY; // включительно
  let nights = 0;
  for (const r of reservations) {
    const ci = isoToUtc(r.checkInIso);
    const co = isoToUtc(r.checkOutIso); // checkOut эксклюзивен
    const overlapStart = Math.max(ci, periodStart);
    const overlapEnd = Math.min(co, periodEndExclusive);
    if (overlapEnd > overlapStart) {
      nights += Math.round((overlapEnd - overlapStart) / MS_PER_DAY);
    }
  }
  return nights;
}

/**
 * Доступные номеро-ночи: сумма по дням периода числа Room, не в
 * `OUT_OF_ORDER` на эту Stay_Date (Req 15.6, 15.8).
 *
 * @param totalRooms     общее число Room тенанта (активных).
 * @param oooRoomDays    карта `stayDateIso -> число OOO Room на эту дату`.
 * @param periodDates    список Stay_Date периода (включительно).
 */
export function availableRoomNights(
  totalRooms: number,
  oooRoomDays: ReadonlyMap<string, number>,
  periodDates: readonly string[],
): number {
  let total = 0;
  for (const date of periodDates) {
    const ooo = oooRoomDays.get(date) ?? 0;
    const available = Math.max(0, totalRooms - ooo);
    total += available;
  }
  return total;
}

/**
 * Occupancy в процентах с округлением до одного знака (Req 15.6).
 * При нулевом знаменателе возвращает 0.0.
 */
export function occupancyPercent(sold: number, available: number): number {
  if (available <= 0) {
    return 0;
  }
  const pct = (sold / available) * 100;
  return Math.round(pct * 10) / 10;
}

/**
 * ADR (Req 15.7): выручка от проживания / проданные номеро-ночи, KZT с
 * банковским округлением. При нуле проданных ночей возвращает `null`
 * (UI отображает `—`).
 */
export function adr(
  lodgingRevenue: Decimal.Value,
  soldNights: number,
): Decimal | null {
  if (soldNights <= 0) {
    return null;
  }
  return toKzt(new Decimal(lodgingRevenue).dividedBy(soldNights));
}

/**
 * RevPAR (Req 15.8): выручка от проживания / доступные номеро-ночи, KZT с
 * банковским округлением. При нулевом знаменателе возвращает 0.00.
 */
export function revpar(
  lodgingRevenue: Decimal.Value,
  availableNights: number,
): Decimal {
  if (availableNights <= 0) {
    return toKzt(0);
  }
  return toKzt(new Decimal(lodgingRevenue).dividedBy(availableNights));
}

/** Метод оплаты (Req 15.9). */
export type PaymentMethod = "CASH" | "CARD" | "BANK_TRANSFER" | "KASPI";

/** Платёж/сторно для разбивки выручки (Req 15.9). */
export interface RevenuePayment {
  readonly dayIso: string;
  readonly method: PaymentMethod;
  /** Сумма; для сторно — отрицательная (учитывается со знаком). */
  readonly amount: Decimal.Value;
}

/** Разбивка по методам оплаты за один день. */
export interface DailyRevenueRow {
  readonly dayIso: string;
  readonly cash: Decimal;
  readonly card: Decimal;
  readonly bankTransfer: Decimal;
  readonly kaspi: Decimal;
  readonly total: Decimal;
}

/**
 * Daily revenue (Req 15.9): суммирует платежи по дням и методам с учётом
 * сторнирований (отрицательные суммы). Возвращает строки по дням периода.
 */
export function dailyRevenue(
  payments: readonly RevenuePayment[],
  periodDates: readonly string[],
): DailyRevenueRow[] {
  const byDay = new Map<string, Record<PaymentMethod, Decimal>>();
  for (const date of periodDates) {
    byDay.set(date, {
      CASH: new Decimal(0),
      CARD: new Decimal(0),
      BANK_TRANSFER: new Decimal(0),
      KASPI: new Decimal(0),
    });
  }
  for (const p of payments) {
    const row = byDay.get(p.dayIso);
    if (!row) {
      continue;
    }
    row[p.method] = row[p.method].plus(new Decimal(p.amount));
  }

  return periodDates.map((date) => {
    const row = byDay.get(date)!;
    const cash = toKzt(row.CASH);
    const card = toKzt(row.CARD);
    const bankTransfer = toKzt(row.BANK_TRANSFER);
    const kaspi = toKzt(row.KASPI);
    return {
      dayIso: date,
      cash,
      card,
      bankTransfer,
      kaspi,
      total: toKzt(cash.plus(card).plus(bankTransfer).plus(kaspi)),
    };
  });
}

/** Итоги по методам за весь период (Req 15.9, 15.10). */
export interface PaymentTotals {
  readonly cash: Decimal;
  readonly card: Decimal;
  readonly bankTransfer: Decimal;
  readonly kaspi: Decimal;
  readonly total: Decimal;
}

/** Суммирует платежи по методам со знаком (сторно отрицательны). */
export function paymentTotals(
  payments: readonly RevenuePayment[],
): PaymentTotals {
  let cash = new Decimal(0);
  let card = new Decimal(0);
  let bank = new Decimal(0);
  let kaspi = new Decimal(0);
  for (const p of payments) {
    const amt = new Decimal(p.amount);
    if (p.method === "CASH") cash = cash.plus(amt);
    else if (p.method === "CARD") card = card.plus(amt);
    else if (p.method === "BANK_TRANSFER") bank = bank.plus(amt);
    else kaspi = kaspi.plus(amt);
  }
  const c = toKzt(cash);
  const cd = toKzt(card);
  const b = toKzt(bank);
  const k = toKzt(kaspi);
  return {
    cash: c,
    card: cd,
    bankTransfer: b,
    kaspi: k,
    total: toKzt(c.plus(cd).plus(b).plus(k)),
  };
}
