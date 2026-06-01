import { addKzt, type Decimal } from "@hotel-pms/shared";

/**
 * Hotel PMS — Pricing_Service (task 6.1, Req 8.4, 8.5, 8.6, 8.7).
 *
 * Чистая детерминированная логика расчёта стоимости Reservation:
 * сумма цены применимого Rate_Plan по каждой Stay_Date диапазона
 * `[checkIn, checkOut)` для Room_Type брони.
 *
 * Применимость Rate_Plan к Stay_Date (Req 8.1, 8.2): план активен
 * (`deletedAt == null`), привязан к нужному `roomTypeId`, и Stay_Date
 * входит в `[validFrom, validTo]` ВКЛЮЧИТЕЛЬНО (validTo инклюзивна —
 * см. schema.prisma и validation Rate_Plan).
 *
 * Tie-breaker при нескольких применимых планах на одну Stay_Date
 * (design.md Property 11, Req 8.5/8.6):
 *   1. более поздний `createdAt` (свежий план побеждает);
 *   2. при равенстве `createdAt` — лексикографически МЕНЬШИЙ `id`.
 * Выбор детерминирован: повторный вызов на тех же входах даёт тот же
 * результат (Property 11 / Req 8.4).
 *
 * Если хотя бы на одну Stay_Date нет применимого плана (Req 8.7):
 * результат помечается `needsManualPricing = true`, `total = 0.00`, и
 * `lodgingCharges` пуст (начисления LODGING не создаются до ручной
 * цены). Иначе — `needsManualPricing = false`, `total` = сумма, и
 * `lodgingCharges` содержит по одной строке на Stay_Date (Req 9.2).
 *
 * Денежные операции — через KZT-хелперы (банковское округление до 2
 * знаков). Чистый модуль без Prisma/Next.js: вызывающий Server Action
 * (task 6.4/6.5) грузит Rate_Plan из БД и передаёт сюда.
 */

const MS_PER_DAY = 86_400_000;

/** Применимый план в форме, достаточной для расчёта. */
export interface PricingRatePlan {
  readonly id: string;
  readonly roomTypeId: string;
  /** ISO `YYYY-MM-DD`, включительно. */
  readonly validFromIso: string;
  /** ISO `YYYY-MM-DD`, ВКЛЮЧИТЕЛЬНО. */
  readonly validToIso: string;
  /** Цена за ночь (Decimal.Value: Prisma.Decimal | string | number). */
  readonly pricePerNight: Decimal.Value;
  /** Метка времени создания (для tie-breaker по свежести). */
  readonly createdAt: Date;
  /** Активность: учитываем только `deletedAt == null`. */
  readonly deletedAt?: Date | null;
}

/** Начисление LODGING за одну Stay_Date. */
export interface LodgingCharge {
  /** ISO `YYYY-MM-DD` соответствующей Stay_Date. */
  readonly stayDateIso: string;
  /** Цена за эту ночь (`.toFixed(2)`-совместимая строка). */
  readonly amount: string;
  /** Выбранный для этой даты Rate_Plan. */
  readonly ratePlanId: string;
}

export interface PricingResult {
  /** true, если хотя бы на одну Stay_Date нет применимого плана (Req 8.7). */
  readonly needsManualPricing: boolean;
  /** Итоговая стоимость (`.toFixed(2)` строка). `0.00`, если manual. */
  readonly total: string;
  /** Per-Stay_Date начисления LODGING (пусто, если manual). */
  readonly lodgingCharges: readonly LodgingCharge[];
}

function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

function utcMsToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Перечисляет Stay_Date диапазона `[checkIn, checkOut)` (Req 5.3): от
 * заезда включительно до выезда исключительно.
 */
export function stayDates(checkInIso: string, checkOutIso: string): string[] {
  const startMs = isoToUtcMs(checkInIso);
  const endMs = isoToUtcMs(checkOutIso);
  const out: string[] = [];
  for (let ms = startMs; ms < endMs; ms += MS_PER_DAY) {
    out.push(utcMsToIso(ms));
  }
  return out;
}

/** Входит ли Stay_Date в `[validFrom, validTo]` включительно. */
function planCoversDate(plan: PricingRatePlan, stayDateIso: string): boolean {
  const ms = isoToUtcMs(stayDateIso);
  return (
    ms >= isoToUtcMs(plan.validFromIso) && ms <= isoToUtcMs(plan.validToIso)
  );
}

/**
 * Выбирает применимый план для одной Stay_Date с tie-breaker (Req 8.5,
 * 8.6). Возвращает `null`, если применимого плана нет.
 */
export function selectRatePlanForDate(
  plans: readonly PricingRatePlan[],
  roomTypeId: string,
  stayDateIso: string,
): PricingRatePlan | null {
  const applicable = plans.filter(
    (p) =>
      (p.deletedAt ?? null) === null &&
      p.roomTypeId === roomTypeId &&
      planCoversDate(p, stayDateIso),
  );
  if (applicable.length === 0) {
    return null;
  }
  // Tie-breaker: позднее createdAt → меньший id.
  return applicable.reduce((best, cur) => {
    const dt = cur.createdAt.getTime() - best.createdAt.getTime();
    if (dt > 0) {
      return cur;
    }
    if (dt < 0) {
      return best;
    }
    // createdAt равны → лексикографически меньший id.
    return cur.id < best.id ? cur : best;
  });
}

/**
 * Считает стоимость Reservation (Req 8.4–8.7). Детерминирована:
 * Property 11. Не обращается к БД.
 */
export function calculatePricing(args: {
  readonly roomTypeId: string;
  readonly checkInIso: string;
  readonly checkOutIso: string;
  readonly ratePlans: readonly PricingRatePlan[];
}): PricingResult {
  const dates = stayDates(args.checkInIso, args.checkOutIso);
  const charges: LodgingCharge[] = [];

  for (const stayDateIso of dates) {
    const plan = selectRatePlanForDate(
      args.ratePlans,
      args.roomTypeId,
      stayDateIso,
    );
    if (!plan) {
      // Req 8.7: нет плана хотя бы на одну дату → ручная цена.
      return { needsManualPricing: true, total: "0.00", lodgingCharges: [] };
    }
    charges.push({
      stayDateIso,
      amount: addKzt(0, plan.pricePerNight).toFixed(2),
      ratePlanId: plan.id,
    });
  }

  // Пустой диапазон (0 ночей) сюда не дойдёт — валидация дат это
  // отсекает раньше; но если дошёл, total = 0.00 без manual-флага.
  const total = addKzt(0, ...charges.map((c) => c.amount)).toFixed(2);
  return { needsManualPricing: false, total, lodgingCharges: charges };
}
