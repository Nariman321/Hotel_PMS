/**
 * Hotel PMS — Property-Based Test P13 «Money Rounding Consistency»
 * (task 18.13, Req 8.1, 8.9, 9.2, 15.7, 15.8, 15.9, 15.10).
 *
 * Свойства, проверяемые на случайных денежных суммах KZT:
 *   1. Банковское округление до 0.01 KZT (HALF_EVEN) — `toKzt` всегда
 *      даёт ровно 2 знака и идемпотентен.
 *   2. Round-trip: `parseKzt(formatKzt(x)) === x` для любого `x` с ≤2
 *      знаками и `|x| ≤ KZT_MAX` (Req 8.9).
 *   3. Ассоциативность/коммутативность сложения с округлением в конце:
 *      `addKzt(a, b) === addKzt(b, a)` (Req 9.2).
 *   4. `subKzt(a, b) === -subKzt(b, a)` (сторно симметрично, Req 9.7).
 *   5. `formatKzt` идемпотентен относительно повторного парсинга.
 *
 * Harness: fast-check (task 18.1). Денежные арбитрари генерируют суммы
 * как целое число «тиынов» (1/100 тенге) в пределах ±KZT_MAX, что
 * гарантирует ровно 2 знака после запятой без артефактов float.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  addKzt,
  Decimal,
  formatKzt,
  KZT_MAX,
  parseKzt,
  subKzt,
  toKzt,
} from "./money.js";

/** Максимум в «тиынах» (1/100 KZT): 999 999 999.99 → 99 999 999 999. */
const MAX_TIYIN = 99_999_999_999;

/** Decimal с ≤2 знаками и |x| ≤ KZT_MAX из целого числа тиынов. */
const kztArb: fc.Arbitrary<Decimal> = fc
  .integer({ min: -MAX_TIYIN, max: MAX_TIYIN })
  .map((tiyin) => new Decimal(tiyin).dividedBy(100).toDecimalPlaces(2));

/** Произвольное «сырое» число (любая точность) для проверки округления. */
const rawAmountArb: fc.Arbitrary<number> = fc.double({
  min: -1_000_000,
  max: 1_000_000,
  noNaN: true,
  noDefaultInfinity: true,
});

const RUNS = 500;

describe("P13 Money Rounding — toKzt (банковское округление)", () => {
  it("всегда даёт ровно 2 знака после запятой", () => {
    fc.assert(
      fc.property(rawAmountArb, (x) => {
        const r = toKzt(x);
        expect(r.decimalPlaces()).toBeLessThanOrEqual(2);
        // toFixed(2) round-trips через сам toKzt без изменений.
        expect(toKzt(r.toFixed(2)).eq(r)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });

  it("идемпотентен: toKzt(toKzt(x)) === toKzt(x)", () => {
    fc.assert(
      fc.property(rawAmountArb, (x) => {
        const once = toKzt(x);
        const twice = toKzt(once);
        expect(twice.eq(once)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });

  it("использует HALF_EVEN на граничных .005 случаях", () => {
    // 0.005 → 0.00 (к чётному), 0.015 → 0.02 (к чётному), 0.025 → 0.02.
    expect(toKzt("0.005").toFixed(2)).toBe("0.00");
    expect(toKzt("0.015").toFixed(2)).toBe("0.02");
    expect(toKzt("0.025").toFixed(2)).toBe("0.02");
    expect(toKzt("0.035").toFixed(2)).toBe("0.04");
  });
});

describe("P13 Money Rounding — round-trip parse/format (Req 8.9)", () => {
  it("parseKzt(formatKzt(x)) === x для всех валидных сумм", () => {
    fc.assert(
      fc.property(kztArb, (x) => {
        expect(parseKzt(formatKzt(x)).eq(x)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });

  it("formatKzt идемпотентен через повторный парс", () => {
    fc.assert(
      fc.property(kztArb, (x) => {
        const formatted = formatKzt(x);
        const reparsed = parseKzt(formatted);
        expect(formatKzt(reparsed)).toBe(formatted);
      }),
      { numRuns: RUNS },
    );
  });

  it("никогда не превышает KZT_MAX по модулю", () => {
    fc.assert(
      fc.property(kztArb, (x) => {
        expect(x.abs().lessThanOrEqualTo(KZT_MAX)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });
});

describe("P13 Money Rounding — арифметика (Req 9.2, 9.7)", () => {
  // Половинный диапазон, чтобы суммы двух не вылетали за пределы Decimal.
  const HALF_TIYIN = Math.floor(MAX_TIYIN / 2);
  const halfArb = fc
    .integer({ min: -HALF_TIYIN, max: HALF_TIYIN })
    .map((t) => new Decimal(t).dividedBy(100).toDecimalPlaces(2));

  it("addKzt коммутативна: a + b === b + a", () => {
    fc.assert(
      fc.property(halfArb, halfArb, (a, b) => {
        expect(addKzt(a, b).eq(addKzt(b, a))).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });

  it("addKzt ассоциативна: (a+b)+c === a+(b+c)", () => {
    const THIRD_TIYIN = Math.floor(MAX_TIYIN / 3);
    const thirdArb = fc
      .integer({ min: -THIRD_TIYIN, max: THIRD_TIYIN })
      .map((t) => new Decimal(t).dividedBy(100).toDecimalPlaces(2));
    fc.assert(
      fc.property(thirdArb, thirdArb, thirdArb, (a, b, c) => {
        const left = addKzt(addKzt(a, b), c);
        const right = addKzt(a, addKzt(b, c));
        expect(left.eq(right)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });

  it("subKzt антисимметрична: a - b === -(b - a)", () => {
    fc.assert(
      fc.property(halfArb, halfArb, (a, b) => {
        expect(subKzt(a, b).eq(subKzt(b, a).negated())).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });

  it("addKzt(x, 0) === toKzt(x) (нейтральный элемент)", () => {
    fc.assert(
      fc.property(kztArb, (x) => {
        expect(addKzt(x, 0).eq(toKzt(x))).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });
});
