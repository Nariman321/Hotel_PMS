/**
 * Hotel PMS — unit-тесты расчёта остатка Folio (task 5.2, Req 6.4, 6.6,
 * 9.5).
 *
 * Validates: Requirements 6.4, 6.6, 9.5
 */

import { describe, expect, it } from "vitest";

import {
  isSettled,
  outstandingBalance,
  sumCharges,
  sumPayments,
} from "./folio-balance";

describe("outstandingBalance — Σcharges − Σpayments (Req 9.5)", () => {
  it("returns 0 for empty folio", () => {
    expect(outstandingBalance([], []).toFixed(2)).toBe("0.00");
  });

  it("equals charges when no payments", () => {
    expect(outstandingBalance(["10000.00", "5000.00"], []).toFixed(2)).toBe(
      "15000.00",
    );
  });

  it("is zero when fully paid", () => {
    expect(
      outstandingBalance(["15000.00"], ["10000.00", "5000.00"]).toFixed(2),
    ).toBe("0.00");
  });

  it("is positive with a remaining balance", () => {
    expect(outstandingBalance(["15000.00"], ["5000.00"]).toFixed(2)).toBe(
      "10000.00",
    );
  });

  it("is negative on overpayment", () => {
    expect(outstandingBalance(["10000.00"], ["12000.00"]).toFixed(2)).toBe(
      "-2000.00",
    );
  });

  it("handles reversal rows (negative amounts) without special casing", () => {
    // charge 15000, reverse -5000 → net 10000; payment 10000 → settled.
    expect(
      outstandingBalance(["15000.00", "-5000.00"], ["10000.00"]).toFixed(2),
    ).toBe("0.00");
  });

  it("applies banker's rounding via KZT helpers", () => {
    expect(outstandingBalance(["0.005"], []).toFixed(2)).toBe("0.00");
    expect(outstandingBalance(["0.015"], []).toFixed(2)).toBe("0.02");
  });
});

describe("isSettled — Req 6.4/6.6", () => {
  it("true only when balance is exactly 0.00", () => {
    expect(isSettled(["100.00"], ["100.00"])).toBe(true);
    expect(isSettled([], [])).toBe(true);
    expect(isSettled(["100.00"], ["99.99"])).toBe(false);
    expect(isSettled(["100.00"], ["100.01"])).toBe(false); // overpay ≠ settled
  });
});

describe("sumCharges / sumPayments", () => {
  it("sum a list of amounts with two-decimal rounding", () => {
    expect(sumCharges(["10.00", "20.50", "0.50"]).toFixed(2)).toBe("31.00");
    expect(sumPayments([]).toFixed(2)).toBe("0.00");
  });
});
