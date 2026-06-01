import { describe, expect, it } from "vitest";

import {
  REPORT_RANGE_MAX_DAYS,
  daysBetweenIso,
  expandDateRange,
  isValidIsoDate,
  localizeReportError,
  validateDateRange,
  validateShiftInterval,
} from "./report-params";

/**
 * Тесты валидации параметров отчётов (task 11.6, Req 15.4, 15.5, 15.11).
 */

describe("isValidIsoDate", () => {
  it("принимает валидные даты", () => {
    expect(isValidIsoDate("2026-05-30")).toBe(true);
    expect(isValidIsoDate("2028-02-29")).toBe(true); // високосный
  });
  it("отклоняет невалидные", () => {
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("nope")).toBe(false);
  });
});

describe("daysBetweenIso", () => {
  it("считает разницу в днях", () => {
    expect(daysBetweenIso("2026-01-01", "2026-01-01")).toBe(0);
    expect(daysBetweenIso("2026-01-01", "2026-01-31")).toBe(30);
  });
});

describe("validateDateRange (Req 15.4, 15.5)", () => {
  it("принимает валидный диапазон", () => {
    expect(validateDateRange("2026-01-01", "2026-01-31").ok).toBe(true);
  });
  it("отклоняет start > end", () => {
    const r = validateDateRange("2026-02-01", "2026-01-01");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("errors.reports.rangeInvalid");
  });
  it("принимает ровно 366 дней", () => {
    // 2024 високосный: 366 дней включительно с 01-01 → delta 365.
    expect(validateDateRange("2024-01-01", "2024-12-31").ok).toBe(true);
  });
  it("отклоняет диапазон > 366 дней", () => {
    const r = validateDateRange("2024-01-01", "2025-01-02");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("errors.reports.rangeTooLong");
  });
  it("отклоняет невалидную дату", () => {
    const r = validateDateRange("2026-02-30", "2026-03-01");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("errors.reports.dateInvalid");
  });
});

describe("validateShiftInterval (Req 15.11)", () => {
  it("принимает интервал < 48 часов", () => {
    expect(
      validateShiftInterval("2026-05-30T08:00:00Z", "2026-05-30T20:00:00Z").ok,
    ).toBe(true);
  });
  it("отклоняет start >= end", () => {
    const r = validateShiftInterval(
      "2026-05-30T20:00:00Z",
      "2026-05-30T08:00:00Z",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("errors.reports.shiftInvalid");
  });
  it("отклоняет интервал > 48 часов", () => {
    const r = validateShiftInterval(
      "2026-05-30T08:00:00Z",
      "2026-06-01T09:00:00Z",
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("errors.reports.shiftTooLong");
  });
});

describe("expandDateRange", () => {
  it("разворачивает диапазон включительно", () => {
    expect(expandDateRange("2026-01-01", "2026-01-03")).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
    ]);
  });
  it("один день", () => {
    expect(expandDateRange("2026-01-01", "2026-01-01")).toEqual(["2026-01-01"]);
  });
});

describe("localizeReportError", () => {
  it("локализует и падает на ru", () => {
    expect(localizeReportError("errors.reports.rangeTooLong", "en")).toContain(
      String(REPORT_RANGE_MAX_DAYS),
    );
    expect(
      localizeReportError("errors.reports.forbidden", "fr" as never),
    ).toContain("доступа");
  });
});
