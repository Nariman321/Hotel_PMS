/**
 * Hotel PMS — unit-тесты валидации Rate_Plan Server Actions (task 3.3).
 *
 * Покрываем чистую валидацию `createRatePlanSchema` и
 * `updateRatePlanSchema` (Req 8.1, 8.2, 8.3), плюс резерв локализации
 * (Req 12.13). Сами Server-Action слои с Prisma-запросами на
 * существование Room_Type и AuditLog тестируются интеграционно (фаза
 * 18); здесь — только то, что выполняется без БД.
 *
 * Validates: Requirements 8.1, 8.2, 8.3, 12.13
 */

import { Decimal } from "@hotel-pms/shared";
import { describe, expect, it } from "vitest";

import {
  createRatePlanSchema,
  daysBetweenIsoDates,
  fieldErrorsFromZod,
  isoDateToUtcDate,
  localizeRatePlanError,
  RATE_PLAN_FALLBACK_LOCALE,
  RATE_PLAN_NAME_MAX,
  RATE_PLAN_NAME_MIN,
  RATE_PLAN_RANGE_MAX_DAYS,
  rawRatePlanFromFormData,
  ratePlanDateSchema,
  ratePlanNameSchema,
  ratePlanRoomTypeIdSchema,
  shapeRatePlanInput,
  updateRatePlanSchema,
  type RatePlanErrorKey,
} from "./validation";

const VALID_ROOM_TYPE_ID = "11111111-2222-4333-8444-555555555555";

const VALID_INPUT = {
  name: "Базовый тариф",
  roomTypeId: VALID_ROOM_TYPE_ID,
  validFrom: "2026-06-01",
  validTo: "2026-06-30",
  pricePerNight: "12500.00",
};

// =========================================================================
// Happy path
// =========================================================================

describe("createRatePlanSchema — happy path (Req 8.1, 8.2)", () => {
  it("accepts a fully valid payload and parses price into Decimal(2)", () => {
    const result = createRatePlanSchema.safeParse(VALID_INPUT);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Базовый тариф");
      expect(result.data.roomTypeId).toBe(VALID_ROOM_TYPE_ID);
      expect(result.data.validFrom).toBe("2026-06-01");
      expect(result.data.validTo).toBe("2026-06-30");
      expect(result.data.pricePerNight).toBeInstanceOf(Decimal);
      expect(result.data.pricePerNight.toFixed(2)).toBe("12500.00");
    }
  });

  it("trims surrounding whitespace from name", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      name: "   Премиум   ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Премиум");
    }
  });

  it("accepts a one-day range (validFrom == validTo)", () => {
    // Req 8.2: «дата начала меньше или равна дате окончания» — равенство
    // допустимо, это план на один календарный день.
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-07-15",
      validTo: "2026-07-15",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a range of exactly 365 calendar days (delta = 364)", () => {
    // 365 дней включительно: с 2026-01-01 по 2026-12-31 (delta = 364).
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });
    expect(result.success).toBe(true);
    expect(daysBetweenIsoDates("2026-01-01", "2026-12-31")).toBe(364);
  });
});

// =========================================================================
// name (Req 8.1, design.md @db.VarChar(120))
// =========================================================================

describe("ratePlanNameSchema — Req 8.1, length 1..120", () => {
  it.each<[label: string, name: string]>([
    [`min length ${RATE_PLAN_NAME_MIN}`, "A"],
    ["cyrillic with spaces", "Базовый тариф"],
    ["latin", "Standard rate"],
    ["digits and punctuation", "2026 Q3 — promo"],
    [`max length ${RATE_PLAN_NAME_MAX}`, "x".repeat(RATE_PLAN_NAME_MAX)],
    ["emoji within length", "Лето 🏖️"],
  ])("accepts a valid name: %s", (_label, value) => {
    expect(ratePlanNameSchema.safeParse(value).success).toBe(true);
  });

  it.each<[label: string, name: string]>([
    ["empty", ""],
    ["only whitespace", "   "],
    [
      `longer than ${RATE_PLAN_NAME_MAX} after trim`,
      "x".repeat(RATE_PLAN_NAME_MAX + 1),
    ],
    ["internal tab", "Base\trate"],
    ["internal newline", "Base\nrate"],
    ["internal del char", "Base\u007Frate"],
  ])("rejects an invalid name: %s", (_label, value) => {
    expect(ratePlanNameSchema.safeParse(value).success).toBe(false);
  });

  it("trims whitespace around name before length check", () => {
    expect(ratePlanNameSchema.parse("  ABC  ")).toBe("ABC");
  });
});

// =========================================================================
// roomTypeId (Req 8.1)
// =========================================================================

describe("ratePlanRoomTypeIdSchema — Req 8.1 (UUID)", () => {
  it("accepts a canonical UUID", () => {
    expect(ratePlanRoomTypeIdSchema.safeParse(VALID_ROOM_TYPE_ID).success).toBe(
      true,
    );
  });

  it.each([
    "",
    "not-a-uuid",
    "11111111-2222-4333-8444",
    "11111111222243338444555555555555",
    " 11111111-2222-4333-8444-555555555555",
  ])("rejects malformed roomTypeId: %s", (value) => {
    expect(ratePlanRoomTypeIdSchema.safeParse(value).success).toBe(false);
  });
});

// =========================================================================
// Date format (ISO YYYY-MM-DD, real calendar date)
// =========================================================================

describe("ratePlanDateSchema — ISO calendar date", () => {
  it.each([
    "2026-01-01",
    "2026-12-31",
    "2024-02-29", // leap year
    "1900-01-01",
  ])("accepts a valid calendar date: %s", (value) => {
    expect(ratePlanDateSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["wrong format dd.mm.yyyy", "01.06.2026"],
    ["wrong format slashes", "2026/06/01"],
    ["short year", "26-06-01"],
    ["with time", "2026-06-01T00:00:00Z"],
    ["non-leap Feb 29", "2025-02-29"],
    ["impossible day", "2026-02-30"],
    ["impossible month", "2026-13-01"],
    ["zero month", "2026-00-15"],
    ["zero day", "2026-06-00"],
    ["leading whitespace", " 2026-06-01"],
  ] as const)("rejects %s: %s", (_label, value) => {
    expect(ratePlanDateSchema.safeParse(value).success).toBe(false);
  });
});

describe("isoDateToUtcDate — UTC midnight", () => {
  it("returns UTC midnight for a valid ISO date", () => {
    const dt = isoDateToUtcDate("2026-06-15");
    expect(dt.toISOString()).toBe("2026-06-15T00:00:00.000Z");
  });
});

describe("daysBetweenIsoDates — calendar day delta", () => {
  it("returns 0 for the same date", () => {
    expect(daysBetweenIsoDates("2026-06-01", "2026-06-01")).toBe(0);
  });
  it("returns positive delta for forward range", () => {
    expect(daysBetweenIsoDates("2026-06-01", "2026-06-30")).toBe(29);
  });
  it("returns negative delta for reversed range", () => {
    expect(daysBetweenIsoDates("2026-06-30", "2026-06-01")).toBe(-29);
  });
  it("counts the full leap year correctly", () => {
    expect(daysBetweenIsoDates("2024-01-01", "2024-12-31")).toBe(365);
  });
});

// =========================================================================
// Range constraint (Req 8.2)
// =========================================================================

describe("createRatePlanSchema — date range constraint (Req 8.2)", () => {
  it("rejects when validFrom > validTo with rangeInvalid", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-06-30",
      validTo: "2026-06-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.validTo).toBe("errors.ratePlan.rangeInvalid");
    }
  });

  it(`rejects a range longer than ${RATE_PLAN_RANGE_MAX_DAYS} days`, () => {
    // 366 calendar days inclusive: delta = 365.
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-01-01",
      validTo: "2027-01-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.validTo).toBe("errors.ratePlan.rangeInvalid");
    }
  });

  it("accepts a range of exactly 365 days (boundary)", () => {
    // 365 calendar days: 2026-01-01 to 2026-12-31, delta = 364.
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a range of 366 days by exactly one day (off-by-one boundary)", () => {
    // 366 calendar days: 2026-01-01 to 2027-01-01, delta = 365.
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-01-01",
      validTo: "2027-01-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.validTo).toBe("errors.ratePlan.rangeInvalid");
    }
  });

  it("does not run range refinement when one of the dates is malformed", () => {
    // If validFrom is invalid, range check shouldn't run; validFrom
    // gets dateInvalid, validTo passes through.
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "not-a-date",
      validTo: "2026-06-30",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.validFrom).toBe("errors.ratePlan.dateInvalid");
      expect(errors.validTo).toBeUndefined();
    }
  });
});

// =========================================================================
// pricePerNight (Req 8.1)
// =========================================================================

describe("createRatePlanSchema — pricePerNight (Req 8.1)", () => {
  it.each<[label: string, value: string]>([
    ["min positive", "0.01"],
    ["max", "999999999.99"],
    ["whole number without fraction", "12500"],
    ["one decimal", "12500.5"],
    ["two decimals", "12500.50"],
    ["large integer-only", "999999999"],
  ])("accepts a valid price: %s", (_label, value) => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      pricePerNight: value,
    });
    expect(result.success).toBe(true);
  });

  it("rejects price = 0.00 with priceOutOfRange (must be >= 0.01)", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      pricePerNight: "0.00",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.pricePerNight).toBe("errors.ratePlan.priceOutOfRange");
    }
  });

  it("rejects price = 0 with priceOutOfRange", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      pricePerNight: "0",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.pricePerNight).toBe("errors.ratePlan.priceOutOfRange");
    }
  });

  it("rejects price > 999 999 999.99 with priceOutOfRange", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      pricePerNight: "1000000000.00",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      // 10-значная целая часть отвергается regex'ом → priceInvalid.
      expect(errors.pricePerNight).toBe("errors.ratePlan.priceInvalid");
    }
  });

  it("rejects 999 999 999.999 (more than 2 fractional digits) with priceInvalid", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      pricePerNight: "999999999.999",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.pricePerNight).toBe("errors.ratePlan.priceInvalid");
    }
  });

  it.each<[label: string, value: string]>([
    ["three decimals", "12500.123"],
    ["negative", "-100"],
    ["scientific notation", "1e3"],
    ["plus sign", "+100"],
    ["leading dot", ".50"],
    ["trailing dot", "100."],
    ["double dot", "10..00"],
    ["comma decimal", "12500,50"],
    ["NBSP separator", "12\u00A0500.00"],
    ["space separator", "12 500.00"],
    ["letters", "100abc"],
    ["empty", ""],
    ["whitespace only", "   "],
    ["currency suffix", "100 ₸"],
  ])("rejects an invalid price format: %s", (_label, value) => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      pricePerNight: value,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.pricePerNight).toBeDefined();
    }
  });
});

// =========================================================================
// Multi-error collapse
// =========================================================================

describe("createRatePlanSchema — error collapse (Req 8.3)", () => {
  it("collapses to one error per offending field", () => {
    const result = createRatePlanSchema.safeParse({
      name: "",
      roomTypeId: "bad",
      validFrom: "not-a-date",
      validTo: "also-bad",
      pricePerNight: "abc",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors).toEqual({
        name: "errors.ratePlan.nameInvalid",
        roomTypeId: "errors.ratePlan.roomTypeInvalid",
        validFrom: "errors.ratePlan.dateInvalid",
        validTo: "errors.ratePlan.dateInvalid",
        pricePerNight: "errors.ratePlan.priceInvalid",
      });
    }
  });

  it("returns rangeInvalid (not dateInvalid) when both dates are valid but range is wrong", () => {
    const result = createRatePlanSchema.safeParse({
      ...VALID_INPUT,
      validFrom: "2026-12-31",
      validTo: "2026-01-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.validFrom).toBeUndefined();
      expect(errors.validTo).toBe("errors.ratePlan.rangeInvalid");
    }
  });
});

// =========================================================================
// updateRatePlanSchema
// =========================================================================

describe("updateRatePlanSchema — id is required (Req 8.1)", () => {
  it("requires a UUID id", () => {
    const result = updateRatePlanSchema.safeParse({
      ...VALID_INPUT,
      id: "not-a-uuid",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a UUID id and the same shape as create", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateRatePlanSchema.safeParse({ ...VALID_INPUT, id });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.id).toBe(id);
    }
  });

  it("applies the same range constraint as create", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateRatePlanSchema.safeParse({
      ...VALID_INPUT,
      id,
      validFrom: "2026-01-01",
      validTo: "2027-06-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.validTo).toBe("errors.ratePlan.rangeInvalid");
    }
  });
});

// =========================================================================
// Localization (Req 12.13)
// =========================================================================

describe("localizeRatePlanError — fallback to ru (Req 12.13)", () => {
  it("returns ru by default", () => {
    const ru = localizeRatePlanError("errors.ratePlan.priceInvalid");
    expect(ru).toBe(
      localizeRatePlanError(
        "errors.ratePlan.priceInvalid",
        RATE_PLAN_FALLBACK_LOCALE,
      ),
    );
  });

  it("supports kk and en for rangeInvalid (Req 8.2)", () => {
    expect(localizeRatePlanError("errors.ratePlan.rangeInvalid", "en")).toMatch(
      /365 calendar days/i,
    );
    expect(localizeRatePlanError("errors.ratePlan.rangeInvalid", "kk")).toMatch(
      /диапазон|күн/u,
    );
  });

  it("supports kk and en for priceOutOfRange (Req 8.1)", () => {
    expect(
      localizeRatePlanError("errors.ratePlan.priceOutOfRange", "en"),
    ).toMatch(/0\.01/);
    expect(
      localizeRatePlanError("errors.ratePlan.priceOutOfRange", "ru"),
    ).toMatch(/999 999 999/u);
  });

  it("falls back to ru for an unknown key", () => {
    const unknownKey = "errors.ratePlan.totallyNotAKey" as RatePlanErrorKey;
    expect(localizeRatePlanError(unknownKey, "en")).toBe(
      localizeRatePlanError("errors.ratePlan.unknown", "ru"),
    );
  });
});

// =========================================================================
// FormData adapters
// =========================================================================

describe("shapeRatePlanInput / rawRatePlanFromFormData", () => {
  it("converts FormData fields into the schema-expected shape", () => {
    const form = new FormData();
    form.set("name", "Базовый");
    form.set("roomTypeId", VALID_ROOM_TYPE_ID);
    form.set("validFrom", "2026-06-01");
    form.set("validTo", "2026-06-30");
    form.set("pricePerNight", "12500.00");

    const raw = rawRatePlanFromFormData(form);
    const shaped = shapeRatePlanInput(raw);
    expect(shaped.name).toBe("Базовый");
    expect(shaped.roomTypeId).toBe(VALID_ROOM_TYPE_ID);
    expect(shaped.validFrom).toBe("2026-06-01");
    expect(shaped.validTo).toBe("2026-06-30");
    expect(shaped.pricePerNight).toBe("12500.00");

    const result = createRatePlanSchema.safeParse(shaped);
    expect(result.success).toBe(true);
  });

  it("trims whitespace around pricePerNight before validation", () => {
    const form = new FormData();
    form.set("pricePerNight", "  12500.00  ");
    const raw = rawRatePlanFromFormData(form);
    const shaped = shapeRatePlanInput(raw);
    expect(shaped.pricePerNight).toBe("12500.00");
  });

  it("returns undefined for missing fields (not empty string)", () => {
    const form = new FormData();
    const raw = rawRatePlanFromFormData(form);
    expect(raw.name).toBeUndefined();
    expect(raw.roomTypeId).toBeUndefined();
    expect(raw.validFrom).toBeUndefined();
    expect(raw.validTo).toBeUndefined();
    expect(raw.pricePerNight).toBeUndefined();
    expect(raw.id).toBeUndefined();
  });

  it("propagates id field for updateRatePlanSchema use", () => {
    const form = new FormData();
    form.set("id", "00000000-0000-4000-8000-000000000000");
    const raw = rawRatePlanFromFormData(form);
    expect(raw.id).toBe("00000000-0000-4000-8000-000000000000");
  });
});
