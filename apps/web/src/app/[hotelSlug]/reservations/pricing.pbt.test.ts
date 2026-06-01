/**
 * Hotel PMS — Property-Based Test P11 «Pricing Reproducibility &
 * Determinism» (task 18.12, Req 8.4, 8.5, 8.6, 8.7).
 *
 * Свойства на случайных наборах Rate_Plan и диапазонах Reservation
 * одного Room_Type:
 *   1. Детерминизм (Req 8.4): одинаковые входы → одинаковый результат
 *      (`total`, `lodgingCharges`, `needsManualPricing`).
 *   2. Независимость от порядка планов во входном массиве: перестановка
 *      `ratePlans` не меняет результат (tie-breaker строго определён).
 *   3. Tie-breaker детерминирован (Req 8.5/8.6): при равном createdAt
 *      выбирается лексикографически меньший id; иначе — позднее
 *      createdAt. Повторный выбор стабилен.
 *   4. Консистентность суммы: при `needsManualPricing == false`
 *      `total` равен сумме `lodgingCharges.amount`, число начислений
 *      равно числу Stay_Date.
 *   5. Req 8.7: если хотя бы одна Stay_Date без плана →
 *      `needsManualPricing == true`, `total == "0.00"`, начислений нет.
 *
 * Harness: fast-check (task 18.1). Без БД — модуль `pricing.ts` чист.
 */

import { addKzt } from "@hotel-pms/shared";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  calculatePricing,
  selectRatePlanForDate,
  stayDates,
  type PricingRatePlan,
} from "./pricing";

const RT = "rt-standard";
const EPOCH = Date.UTC(2026, 0, 1); // 2026-01-01
const MS_PER_DAY = 86_400_000;

/** ISO YYYY-MM-DD из «дня от эпохи». */
function dayIso(offset: number): string {
  return new Date(EPOCH + offset * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Случайный Rate_Plan в горизонте ~120 дней от эпохи. */
const planArb: fc.Arbitrary<PricingRatePlan> = fc
  .record({
    id: fc
      .string({ minLength: 1, maxLength: 6 })
      .filter((s) => s.trim().length > 0),
    fromDay: fc.integer({ min: 0, max: 100 }),
    span: fc.integer({ min: 0, max: 30 }),
    price: fc.integer({ min: 0, max: 5_000_000 }), // тиыны → ≤50 000 KZT
    createdDay: fc.integer({ min: 0, max: 60 }),
    deleted: fc.boolean(),
    otherRoomType: fc.boolean(),
  })
  .map((r) => ({
    id: r.id,
    roomTypeId: r.otherRoomType ? "rt-other" : RT,
    validFromIso: dayIso(r.fromDay),
    validToIso: dayIso(r.fromDay + r.span),
    pricePerNight: (r.price / 100).toFixed(2),
    createdAt: new Date(EPOCH + r.createdDay * MS_PER_DAY),
    deletedAt: r.deleted ? new Date(EPOCH + 70 * MS_PER_DAY) : null,
  }));

/** Набор планов + диапазон Reservation на том же горизонте. */
const scenarioArb = fc.record({
  ratePlans: fc.array(planArb, { minLength: 0, maxLength: 8 }),
  checkInDay: fc.integer({ min: 0, max: 100 }),
  nights: fc.integer({ min: 1, max: 14 }),
});

const RUNS = 400;

/** Перестановка массива по seed fast-check. */
function shuffle<T>(arr: readonly T[], order: readonly number[]): T[] {
  const indexed = arr.map((v, i) => ({ v, k: order[i] ?? i }));
  indexed.sort((a, b) => a.k - b.k);
  return indexed.map((x) => x.v);
}

describe("P11 Pricing — детерминизм (Req 8.4)", () => {
  it("одинаковые входы → идентичный результат", () => {
    fc.assert(
      fc.property(scenarioArb, ({ ratePlans, checkInDay, nights }) => {
        const args = {
          roomTypeId: RT,
          checkInIso: dayIso(checkInDay),
          checkOutIso: dayIso(checkInDay + nights),
          ratePlans,
        };
        expect(calculatePricing(args)).toEqual(calculatePricing(args));
      }),
      { numRuns: RUNS },
    );
  });

  it("результат не зависит от порядка планов во входе", () => {
    fc.assert(
      fc.property(
        scenarioArb,
        fc.array(fc.integer({ min: 0, max: 1000 }), {
          minLength: 8,
          maxLength: 8,
        }),
        ({ ratePlans, checkInDay, nights }, order) => {
          const base = {
            roomTypeId: RT,
            checkInIso: dayIso(checkInDay),
            checkOutIso: dayIso(checkInDay + nights),
          };
          const forward = calculatePricing({ ...base, ratePlans });
          const shuffled = calculatePricing({
            ...base,
            ratePlans: shuffle(ratePlans, order),
          });
          expect(shuffled).toEqual(forward);
        },
      ),
      { numRuns: RUNS },
    );
  });
});

describe("P11 Pricing — tie-breaker (Req 8.5, 8.6)", () => {
  it("selectRatePlanForDate стабилен относительно перестановки", () => {
    fc.assert(
      fc.property(
        fc.array(planArb, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 0, max: 100 }),
        fc.array(fc.integer({ min: 0, max: 1000 }), {
          minLength: 8,
          maxLength: 8,
        }),
        (plans, day, order) => {
          const iso = dayIso(day);
          const a = selectRatePlanForDate(plans, RT, iso);
          const b = selectRatePlanForDate(shuffle(plans, order), RT, iso);
          expect(b?.id ?? null).toBe(a?.id ?? null);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it("выбранный план: позднее createdAt, при равенстве — меньший id", () => {
    fc.assert(
      fc.property(
        fc.array(planArb, { minLength: 1, maxLength: 8 }),
        fc.integer({ min: 0, max: 100 }),
        (plans, day) => {
          const iso = dayIso(day);
          const chosen = selectRatePlanForDate(plans, RT, iso);
          if (!chosen) {
            return; // нет применимого — нечего проверять
          }
          const applicable = plans.filter(
            (p) =>
              (p.deletedAt ?? null) === null &&
              p.roomTypeId === RT &&
              p.validFromIso <= iso &&
              iso <= p.validToIso,
          );
          for (const p of applicable) {
            const newer = p.createdAt.getTime() > chosen.createdAt.getTime();
            const tieSmaller =
              p.createdAt.getTime() === chosen.createdAt.getTime() &&
              p.id < chosen.id;
            // Никакой применимый план не «лучше» выбранного.
            expect(newer || tieSmaller).toBe(false);
          }
        },
      ),
      { numRuns: RUNS },
    );
  });
});

describe("P11 Pricing — консистентность суммы и manual (Req 8.4, 8.7)", () => {
  it("total == Σ lodgingCharges и число начислений == число ночей", () => {
    fc.assert(
      fc.property(scenarioArb, ({ ratePlans, checkInDay, nights }) => {
        const result = calculatePricing({
          roomTypeId: RT,
          checkInIso: dayIso(checkInDay),
          checkOutIso: dayIso(checkInDay + nights),
          ratePlans,
        });
        if (result.needsManualPricing) {
          expect(result.total).toBe("0.00");
          expect(result.lodgingCharges).toHaveLength(0);
          return;
        }
        expect(result.lodgingCharges).toHaveLength(nights);
        const sum = addKzt(
          0,
          ...result.lodgingCharges.map((c) => c.amount),
        ).toFixed(2);
        expect(result.total).toBe(sum);
      }),
      { numRuns: RUNS },
    );
  });

  it("needsManualPricing ⇔ существует Stay_Date без применимого плана", () => {
    fc.assert(
      fc.property(scenarioArb, ({ ratePlans, checkInDay, nights }) => {
        const checkInIso = dayIso(checkInDay);
        const checkOutIso = dayIso(checkInDay + nights);
        const result = calculatePricing({
          roomTypeId: RT,
          checkInIso,
          checkOutIso,
          ratePlans,
        });
        const anyUncovered = stayDates(checkInIso, checkOutIso).some(
          (d) => selectRatePlanForDate(ratePlans, RT, d) === null,
        );
        expect(result.needsManualPricing).toBe(anyUncovered);
      }),
      { numRuns: RUNS },
    );
  });
});
