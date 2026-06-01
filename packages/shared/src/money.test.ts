/**
 * Hotel PMS — unit-тесты денежных утилит KZT (task 6.3, Req 8.9, 12.9).
 *
 * Покрываем `formatKzt` (неразрывный пробел-разделитель тысяч, символ
 * ₸, банковское округление) и парный `parseKzt` (round-trip, диапазон,
 * запятая/точка, отбраковка мусора).
 *
 * Validates: Requirements 8.9, 12.9
 */

import { describe, expect, it } from "vitest";

import {
  addKzt,
  compareKzt,
  Decimal,
  formatKzt,
  KZT_MAX,
  parseKzt,
  subKzt,
  toKzt,
} from "./money.js";

const NBSP = "\u00A0";
const TENGE = "₸";

describe("formatKzt — Req 8.9 (NBSP тысячи + ₸)", () => {
  it.each<[input: string, expected: string]>([
    ["0", `0${NBSP}${TENGE}`],
    ["100", `100${NBSP}${TENGE}`],
    ["1000", `1${NBSP}000${NBSP}${TENGE}`],
    ["12500", `12${NBSP}500${NBSP}${TENGE}`],
    ["999999999.99", `999${NBSP}999${NBSP}999.99${NBSP}${TENGE}`],
    ["1234.50", `1${NBSP}234.50${NBSP}${TENGE}`],
  ])("formats %s → %s", (input, expected) => {
    expect(formatKzt(input)).toBe(expected);
  });

  it("omits the fraction when it is .00", () => {
    expect(formatKzt("5000.00")).toBe(`5${NBSP}000${NBSP}${TENGE}`);
  });

  it("keeps a non-zero fraction", () => {
    expect(formatKzt("5000.50")).toBe(`5${NBSP}000.50${NBSP}${TENGE}`);
  });

  it("formats negative amounts with a leading minus", () => {
    expect(formatKzt("-2000")).toBe(`-2${NBSP}000${NBSP}${TENGE}`);
  });

  it("applies banker's rounding", () => {
    expect(formatKzt("0.005")).toBe(`0${NBSP}${TENGE}`);
    expect(formatKzt("0.015")).toBe(`0.02${NBSP}${TENGE}`);
  });

  it("is idempotent on already-rounded input", () => {
    const once = formatKzt("12500.5");
    expect(once).toBe(`12${NBSP}500.50${NBSP}${TENGE}`);
  });
});

describe("parseKzt — обратный разбор", () => {
  it.each<[input: string, expected: string]>([
    [`12${NBSP}500${NBSP}${TENGE}`, "12500.00"],
    ["12 500 ₸", "12500.00"],
    ["12500", "12500.00"],
    ["1 234.50", "1234.50"],
    ["1 234,50", "1234.50"], // запятая как десятичный разделитель
    ["0", "0.00"],
    ["-2 000 ₸", "-2000.00"],
    ["100 тенге", "100.00"],
  ])("parses %s → %s", (input, expected) => {
    expect(parseKzt(input).toFixed(2)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "abc",
    "12.345", // > 2 знаков
    "1,2,3",
    "₸",
    "1e3",
  ])("rejects invalid input %s", (input) => {
    expect(() => parseKzt(input)).toThrow();
  });

  it("rejects amounts above KZT_MAX", () => {
    expect(() => parseKzt("1000000000")).toThrow();
  });

  it("accepts exactly KZT_MAX", () => {
    expect(parseKzt(KZT_MAX.toFixed(2)).eq(KZT_MAX)).toBe(true);
  });

  it("throws on non-string input", () => {
    // @ts-expect-error — намеренно неверный тип.
    expect(() => parseKzt(123)).toThrow();
  });
});

describe("round-trip parseKzt(formatKzt(x)) === x (Property 12 preview)", () => {
  it.each([
    "0",
    "0.01",
    "100",
    "12500.50",
    "999999999.99",
    "-2000.00",
    "1234.05",
  ])("round-trips %s", (raw) => {
    const x = toKzt(raw);
    expect(parseKzt(formatKzt(x)).eq(x)).toBe(true);
  });
});

describe("KZT arithmetic helpers", () => {
  it("addKzt sums with two-decimal rounding", () => {
    expect(addKzt("10.00", "20.50", "0.50").toFixed(2)).toBe("31.00");
  });

  it("subKzt can be negative (reversal)", () => {
    expect(subKzt("10.00", "12.00").toFixed(2)).toBe("-2.00");
  });

  it("compareKzt orders amounts", () => {
    expect(compareKzt("10.00", "20.00")).toBe(-1);
    expect(compareKzt("20.00", "10.00")).toBe(1);
    expect(compareKzt("10.00", "10.00")).toBe(0);
  });

  it("re-exported Decimal works", () => {
    expect(new Decimal("1.5").plus("2.5").toFixed(2)).toBe("4.00");
  });
});
