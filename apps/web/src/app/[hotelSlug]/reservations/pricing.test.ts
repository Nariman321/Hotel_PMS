/**
 * Hotel PMS — unit-тесты Pricing_Service (task 6.1, Req 8.4–8.7).
 *
 * Покрываем: перечисление Stay_Date, применимость по диапазону
 * (validTo инклюзивна), tie-breaker (позднее createdAt → меньший id),
 * суммирование, manual-pricing при отсутствии плана, детерминизм
 * (Property 11), исключение soft-deleted планов.
 *
 * Validates: Requirements 8.4, 8.5, 8.6, 8.7
 */

import { describe, expect, it } from "vitest";

import {
  calculatePricing,
  selectRatePlanForDate,
  stayDates,
  type PricingRatePlan,
} from "./pricing";

const RT = "rt-standard";

function plan(
  id: string,
  validFromIso: string,
  validToIso: string,
  price: string,
  createdAt: string,
  opts?: { roomTypeId?: string; deletedAt?: string | null },
): PricingRatePlan {
  return {
    id,
    roomTypeId: opts?.roomTypeId ?? RT,
    validFromIso,
    validToIso,
    pricePerNight: price,
    createdAt: new Date(createdAt),
    deletedAt: opts?.deletedAt ? new Date(opts.deletedAt) : null,
  };
}

// =========================================================================
// stayDates (Req 5.3)
// =========================================================================

describe("stayDates — [checkIn, checkOut)", () => {
  it("lists nights, checkout exclusive", () => {
    expect(stayDates("2026-06-10", "2026-06-13")).toEqual([
      "2026-06-10",
      "2026-06-11",
      "2026-06-12",
    ]);
  });

  it("one night", () => {
    expect(stayDates("2026-06-10", "2026-06-11")).toEqual(["2026-06-10"]);
  });

  it("zero nights → empty", () => {
    expect(stayDates("2026-06-10", "2026-06-10")).toEqual([]);
  });

  it("crosses month boundary", () => {
    expect(stayDates("2026-06-29", "2026-07-02")).toEqual([
      "2026-06-29",
      "2026-06-30",
      "2026-07-01",
    ]);
  });
});

// =========================================================================
// selectRatePlanForDate (Req 8.5, 8.6)
// =========================================================================

describe("selectRatePlanForDate — применимость и tie-breaker", () => {
  it("returns null when no plan covers the date", () => {
    const plans = [
      plan("p1", "2026-06-01", "2026-06-05", "10000", "2026-01-01"),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")).toBeNull();
  });

  it("validTo is inclusive", () => {
    const plans = [
      plan("p1", "2026-06-01", "2026-06-10", "10000", "2026-01-01"),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")?.id).toBe("p1");
  });

  it("validFrom is inclusive", () => {
    const plans = [
      plan("p1", "2026-06-10", "2026-06-20", "10000", "2026-01-01"),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")?.id).toBe("p1");
  });

  it("ignores plans of another room type", () => {
    const plans = [
      plan("p1", "2026-06-01", "2026-06-30", "10000", "2026-01-01", {
        roomTypeId: "other",
      }),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")).toBeNull();
  });

  it("ignores soft-deleted plans", () => {
    const plans = [
      plan("p1", "2026-06-01", "2026-06-30", "10000", "2026-01-01", {
        deletedAt: "2026-02-01",
      }),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")).toBeNull();
  });

  it("picks the later createdAt among overlapping plans (Req 8.5)", () => {
    const plans = [
      plan("p-old", "2026-06-01", "2026-06-30", "10000", "2026-01-01"),
      plan("p-new", "2026-06-01", "2026-06-30", "12000", "2026-03-01"),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")?.id).toBe("p-new");
  });

  it("breaks createdAt ties by smaller id (Req 8.6)", () => {
    const plans = [
      plan("bbb", "2026-06-01", "2026-06-30", "10000", "2026-03-01T00:00:00Z"),
      plan("aaa", "2026-06-01", "2026-06-30", "12000", "2026-03-01T00:00:00Z"),
    ];
    expect(selectRatePlanForDate(plans, RT, "2026-06-10")?.id).toBe("aaa");
  });
});

// =========================================================================
// calculatePricing (Req 8.4, 8.7)
// =========================================================================

describe("calculatePricing", () => {
  it("sums applicable plan price per Stay_Date (Req 8.4)", () => {
    const plans = [
      plan("p1", "2026-06-01", "2026-06-30", "10000.00", "2026-01-01"),
    ];
    const result = calculatePricing({
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-13",
      ratePlans: plans,
    });
    expect(result.needsManualPricing).toBe(false);
    expect(result.total).toBe("30000.00"); // 3 ночи × 10000
    expect(result.lodgingCharges).toHaveLength(3);
    expect(result.lodgingCharges[0]).toEqual({
      stayDateIso: "2026-06-10",
      amount: "10000.00",
      ratePlanId: "p1",
    });
  });

  it("supports different prices across the range", () => {
    const plans = [
      plan("p1", "2026-06-10", "2026-06-10", "10000.00", "2026-01-01"),
      plan("p2", "2026-06-11", "2026-06-12", "15000.00", "2026-01-01"),
    ];
    const result = calculatePricing({
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-13",
      ratePlans: plans,
    });
    // 10000 + 15000 + 15000
    expect(result.total).toBe("40000.00");
    expect(result.lodgingCharges.map((c) => c.ratePlanId)).toEqual([
      "p1",
      "p2",
      "p2",
    ]);
  });

  it("marks manual pricing when any date has no plan (Req 8.7)", () => {
    const plans = [
      plan("p1", "2026-06-10", "2026-06-11", "10000.00", "2026-01-01"),
    ];
    const result = calculatePricing({
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-13", // 12-е без плана
      ratePlans: plans,
    });
    expect(result.needsManualPricing).toBe(true);
    expect(result.total).toBe("0.00");
    expect(result.lodgingCharges).toHaveLength(0);
  });

  it("applies banker's rounding to the total", () => {
    const plans = [
      plan("p1", "2026-06-01", "2026-06-30", "0.005", "2026-01-01"),
    ];
    const result = calculatePricing({
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      ratePlans: plans,
    });
    // 0.005 → per-night округление 0.00, сумма 0.00
    expect(result.total).toBe("0.00");
  });

  it("is deterministic (Property 11) — same input → same result", () => {
    const plans = [
      plan("p-old", "2026-06-01", "2026-06-30", "10000.00", "2026-01-01"),
      plan("p-new", "2026-06-01", "2026-06-30", "12000.00", "2026-03-01"),
    ];
    const args = {
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-13",
      ratePlans: plans,
    };
    expect(calculatePricing(args)).toEqual(calculatePricing(args));
    // выбран новый план → 3 × 12000
    expect(calculatePricing(args).total).toBe("36000.00");
  });

  it("plan order in the input does not affect the result", () => {
    const a = plan(
      "p-old",
      "2026-06-01",
      "2026-06-30",
      "10000.00",
      "2026-01-01",
    );
    const b = plan(
      "p-new",
      "2026-06-01",
      "2026-06-30",
      "12000.00",
      "2026-03-01",
    );
    const forward = calculatePricing({
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      ratePlans: [a, b],
    });
    const reversed = calculatePricing({
      roomTypeId: RT,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      ratePlans: [b, a],
    });
    expect(forward).toEqual(reversed);
  });
});
