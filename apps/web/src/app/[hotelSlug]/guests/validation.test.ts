/**
 * Hotel PMS — unit-тесты валидации Guest Server Actions (task 3.4).
 *
 * Покрываем чистую валидацию `makeCreateGuestSchema` и
 * `makeUpdateGuestSchema` (Req 7.1, 7.4–7.7) плюс резерв локализации
 * (Req 12.13). Сами Server-Action слои с Prisma-запросами на
 * существование Guest и AuditLog тестируются интеграционно (фаза 18);
 * здесь — только то, что выполняется без БД.
 *
 * `todayIso` зафиксирован константой, чтобы тесты были детерминированы
 * и не ломались при пересечении полуночи UTC.
 *
 * Validates: Requirements 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  fieldErrorsFromZod,
  GUEST_BIRTH_DATE_MIN_ISO,
  GUEST_CITIZENSHIP_MAX,
  GUEST_DOCUMENT_MAX,
  GUEST_FALLBACK_LOCALE,
  GUEST_MIDDLE_NAME_MAX,
  GUEST_NAME_MAX,
  GUEST_NAME_MIN,
  guestBirthDateOptionalSchema,
  guestBirthDateSchema,
  guestCitizenshipSchema,
  guestDocumentNumberSchema,
  guestDocumentTypeSchema,
  guestEmailSchema,
  guestMiddleNameSchema,
  guestNameSchema,
  guestPhoneSchema,
  isoDateToUtcDate,
  localizeGuestError,
  makeCreateGuestSchema,
  makeUpdateGuestSchema,
  rawGuestFromFormData,
  shapeGuestInput,
  type GuestErrorKey,
} from "./validation";

/**
 * Фиксированное «сегодня» в TZ тенанта для всех тестов.
 * Любая дата позже этой считается «в будущем» (Req 7.5).
 */
const TODAY_ISO = "2026-06-15";

const VALID_INPUT = {
  lastName: "Иванов",
  firstName: "Иван",
  middleName: "Иванович",
  dateOfBirth: "1990-05-20",
  documentType: "PASSPORT",
  documentNumber: "N12345678",
  citizenship: "Kazakhstan",
  phone: "+77001234567",
  email: "ivan.ivanov@example.com",
};

const createSchema = makeCreateGuestSchema({ todayIso: TODAY_ISO });
const updateSchema = makeUpdateGuestSchema({ todayIso: TODAY_ISO });

// =========================================================================
// Happy path
// =========================================================================

describe("makeCreateGuestSchema — happy path (Req 7.1)", () => {
  it("accepts a fully valid payload with all optional fields", () => {
    const result = createSchema.safeParse(VALID_INPUT);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.lastName).toBe("Иванов");
      expect(result.data.firstName).toBe("Иван");
      expect(result.data.middleName).toBe("Иванович");
      expect(result.data.dateOfBirth).toBe("1990-05-20");
      expect(result.data.documentType).toBe("PASSPORT");
      expect(result.data.documentNumber).toBe("N12345678");
      expect(result.data.citizenship).toBe("Kazakhstan");
      expect(result.data.phone).toBe("+77001234567");
      expect(result.data.email).toBe("ivan.ivanov@example.com");
    }
  });

  it("accepts only required fields (lastName + firstName)", () => {
    const result = createSchema.safeParse({
      lastName: "Doe",
      firstName: "John",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.middleName).toBeUndefined();
      expect(result.data.dateOfBirth).toBeUndefined();
      expect(result.data.documentType).toBeUndefined();
      expect(result.data.documentNumber).toBeUndefined();
      expect(result.data.citizenship).toBeUndefined();
      expect(result.data.phone).toBeUndefined();
      expect(result.data.email).toBeUndefined();
    }
  });

  it('normalizes empty optional fields (`""`) to undefined', () => {
    const result = createSchema.safeParse({
      lastName: "Doe",
      firstName: "John",
      middleName: "",
      dateOfBirth: "",
      documentType: "",
      documentNumber: "",
      citizenship: "",
      phone: "",
      email: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.middleName).toBeUndefined();
      expect(result.data.dateOfBirth).toBeUndefined();
      expect(result.data.documentType).toBeUndefined();
      expect(result.data.documentNumber).toBeUndefined();
      expect(result.data.citizenship).toBeUndefined();
      expect(result.data.phone).toBeUndefined();
      expect(result.data.email).toBeUndefined();
    }
  });

  it("trims surrounding whitespace from name fields", () => {
    const result = createSchema.safeParse({
      lastName: "   Иванов   ",
      firstName: "  Иван  ",
      middleName: "  Иванович  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.lastName).toBe("Иванов");
      expect(result.data.firstName).toBe("Иван");
      expect(result.data.middleName).toBe("Иванович");
    }
  });
});

// =========================================================================
// Names (Req 7.1, 7.4)
// =========================================================================

describe("guestNameSchema — Req 7.1, 7.4 (length 1..100, no control chars)", () => {
  it.each<[label: string, value: string]>([
    [`min length ${GUEST_NAME_MIN}`, "A"],
    ["cyrillic", "Иванов"],
    ["latin", "Doe"],
    ["with hyphen", "Saint-Exupéry"],
    ["with apostrophe", "O'Brien"],
    ["with space", "Van Der Berg"],
    ["kazakh letters", "Әбілқайыр"],
    ["chinese", "习近平"],
    ["diacritics", "Müller"],
    [`max length ${GUEST_NAME_MAX}`, "x".repeat(GUEST_NAME_MAX)],
  ])("accepts a valid name: %s", (_label, value) => {
    expect(guestNameSchema.safeParse(value).success).toBe(true);
  });

  it.each<[label: string, value: string]>([
    ["empty", ""],
    ["only whitespace", "   "],
    [
      `longer than ${GUEST_NAME_MAX} after trim`,
      "x".repeat(GUEST_NAME_MAX + 1),
    ],
    ["internal tab", "Иван\tович"],
    ["internal newline", "Doe\nJoe"],
    ["internal null", "Doe\u0000"],
    ["internal del char", "Doe\u007F"],
  ])("rejects an invalid name: %s", (_label, value) => {
    expect(guestNameSchema.safeParse(value).success).toBe(false);
  });

  it("trims whitespace around name before length check", () => {
    expect(guestNameSchema.parse("  ABC  ")).toBe("ABC");
  });
});

describe("makeCreateGuestSchema — empty lastName/firstName (Req 7.4)", () => {
  it("rejects empty lastName with lastNameInvalid", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      lastName: "",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.lastName).toBe("errors.guest.lastNameInvalid");
    }
  });

  it("rejects empty firstName with firstNameInvalid", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      firstName: "",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.firstName).toBe("errors.guest.firstNameInvalid");
    }
  });

  it("rejects whitespace-only lastName as empty after trim", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      lastName: "    ",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.lastName).toBe("errors.guest.lastNameInvalid");
    }
  });
});

// =========================================================================
// middleName
// =========================================================================

describe("guestMiddleNameSchema — optional 0..100 (Req 7.1)", () => {
  it("accepts undefined / null / empty string as undefined", () => {
    expect(guestMiddleNameSchema.parse(undefined)).toBeUndefined();
    expect(guestMiddleNameSchema.parse(null)).toBeUndefined();
    expect(guestMiddleNameSchema.parse("")).toBeUndefined();
    expect(guestMiddleNameSchema.parse("   ")).toBeUndefined();
  });

  it("accepts a non-empty middle name", () => {
    expect(guestMiddleNameSchema.parse("Иванович")).toBe("Иванович");
  });

  it(`rejects a middle name longer than ${GUEST_MIDDLE_NAME_MAX}`, () => {
    const tooLong = "x".repeat(GUEST_MIDDLE_NAME_MAX + 1);
    expect(guestMiddleNameSchema.safeParse(tooLong).success).toBe(false);
  });

  it("rejects a middle name with control chars", () => {
    expect(guestMiddleNameSchema.safeParse("Ив\u0000ан").success).toBe(false);
  });
});

// =========================================================================
// Phone (Req 7.1, 7.7)
// =========================================================================

describe("guestPhoneSchema — Req 7.1, 7.7 (E.164: ^\\+[1-9]\\d{6,14}$)", () => {
  it.each<[label: string, value: string]>([
    ["minimum 7 digits after +", "+1234567"],
    ["8 digits", "+12345678"],
    ["KZ mobile (12 digits)", "+77001234567"],
    ["RU number (11 digits)", "+79001234567"],
    ["max 15 digits", "+123456789012345"],
    ["leading 9 (not zero)", "+9876543"],
  ])("accepts valid E.164: %s", (_label, value) => {
    expect(guestPhoneSchema.safeParse(value).success).toBe(true);
  });

  it.each<[label: string, value: string]>([
    ["leading zero after +", "+0123456"],
    ["no plus", "12345678"],
    ["double plus", "++1234567890"],
    ["6 digits — one short", "+123456"],
    ["16 digits — one long", "+1234567890123456"],
    ["spaces inside", "+1 555 0100"],
    ["dashes inside", "+1-555-0100"],
    ["parentheses", "+1(555)0100"],
    ["dot separators", "+1.555.0100"],
    ["letters", "+1234ABCD"],
    ["only plus", "+"],
    ["double plus with digits", "++77001234567"],
    ["trailing space (E.164 forbids)", "+77001234567 "],
    ["leading space", " +77001234567"],
    ["unicode digits (Arabic-Indic)", "+١٢٣٤٥٦٧"],
    ["plus then minus", "+-1234567"],
    ["long with leading zero", "+0123456789012345"],
  ])("rejects invalid phone: %s", (_label, value) => {
    expect(guestPhoneSchema.safeParse(value).success).toBe(false);
  });

  it("treats undefined / null / empty string as undefined (optional)", () => {
    expect(guestPhoneSchema.parse(undefined)).toBeUndefined();
    expect(guestPhoneSchema.parse(null)).toBeUndefined();
    expect(guestPhoneSchema.parse("")).toBeUndefined();
  });
});

// =========================================================================
// Email (Req 7.1, 7.6, 7.7)
// =========================================================================

describe("guestEmailSchema — Req 7.6, 7.7 (RFC 5322, ≤254 chars)", () => {
  it.each<[label: string, value: string]>([
    ["simple", "user@example.com"],
    ["plus tag", "user+tag@example.com"],
    ["dot in local", "first.last@example.com"],
    ["subdomain", "user@mail.example.com"],
    ["latin-only kk-style", "abay@kazpost.kz"],
    ["digits in local", "u123@example.com"],
    ["hyphen in domain", "u@my-domain.com"],
  ])("accepts a valid email: %s", (_label, value) => {
    expect(guestEmailSchema.safeParse(value).success).toBe(true);
  });

  it.each<[label: string, value: string]>([
    ["no @", "user.example.com"],
    ["no local part", "@example.com"],
    ["no domain part", "user@"],
    ["space inside", "us er@example.com"],
    ["double @", "u@@example.com"],
    ["dot at start of domain", "u@.example.com"],
    ["trailing dot in domain", "u@example.com."],
    ["leading dot in local", ".user@example.com"],
    ["just a string", "not-an-email"],
  ])("rejects an invalid email: %s", (_label, value) => {
    expect(guestEmailSchema.safeParse(value).success).toBe(false);
  });

  it("rejects an email longer than 254 chars", () => {
    // 255-char local-only would be invalid format too; build one that
    // is structurally valid but >254 chars total.
    const local = "x".repeat(243); // 243
    const value = `${local}@example.com`; // 243 + 12 = 255
    expect(value.length).toBe(255);
    expect(guestEmailSchema.safeParse(value).success).toBe(false);
  });

  it("treats undefined / null / empty / whitespace as undefined", () => {
    expect(guestEmailSchema.parse(undefined)).toBeUndefined();
    expect(guestEmailSchema.parse(null)).toBeUndefined();
    expect(guestEmailSchema.parse("")).toBeUndefined();
    expect(guestEmailSchema.parse("   ")).toBeUndefined();
  });
});

// =========================================================================
// Date of birth (Req 7.5)
// =========================================================================

describe("guestBirthDateSchema — calendar date (Req 7.5)", () => {
  it.each([
    "2026-01-01",
    "2026-12-31",
    "2024-02-29", // leap year
    "1900-01-01",
    "2000-02-29", // century leap
  ])("accepts a valid calendar date: %s", (value) => {
    expect(guestBirthDateSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["wrong format dd.mm.yyyy", "01.06.2026"],
    ["wrong format slashes", "2026/06/01"],
    ["short year", "26-06-01"],
    ["with time", "2026-06-01T00:00:00Z"],
    ["non-leap Feb 29", "2025-02-29"],
    [
      "century non-leap (1900? Yes leap-rule: divisible by 100 not 400)",
      "1900-02-29",
    ],
    ["impossible day", "2026-02-30"],
    ["impossible month", "2026-13-01"],
    ["zero month", "2026-00-15"],
    ["zero day", "2026-06-00"],
    ["leading whitespace", " 2026-06-01"],
    ["text", "yesterday"],
  ] as const)("rejects %s: %s", (_label, value) => {
    expect(guestBirthDateSchema.safeParse(value).success).toBe(false);
  });
});

describe("guestBirthDateOptionalSchema — empty → undefined", () => {
  it("accepts undefined / null / empty string as undefined", () => {
    expect(guestBirthDateOptionalSchema.parse(undefined)).toBeUndefined();
    expect(guestBirthDateOptionalSchema.parse(null)).toBeUndefined();
    expect(guestBirthDateOptionalSchema.parse("")).toBeUndefined();
  });

  it("rejects a malformed non-empty date", () => {
    expect(guestBirthDateOptionalSchema.safeParse("not-a-date").success).toBe(
      false,
    );
  });
});

describe("makeCreateGuestSchema — dateOfBirth range (Req 7.5)", () => {
  it("accepts the lower boundary 1900-01-01", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "1900-01-01",
    });
    expect(result.success).toBe(true);
  });

  it("rejects 1899-12-31 (one day before lower bound)", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "1899-12-31",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthOutOfRange");
    }
  });

  it("accepts today (todayIso boundary)", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: TODAY_ISO,
    });
    expect(result.success).toBe(true);
  });

  it("rejects today + 1 day with dateOfBirthOutOfRange", () => {
    // 2026-06-15 + 1 = 2026-06-16
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "2026-06-16",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthOutOfRange");
    }
  });

  it("rejects far future date with dateOfBirthOutOfRange", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "2099-01-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthOutOfRange");
    }
  });

  it("accepts 2024-02-29 (leap year) when today is later", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "2024-02-29",
    });
    expect(result.success).toBe(true);
  });

  it("rejects 2025-02-29 (non-leap) with dateOfBirthInvalid (format level)", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "2025-02-29",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthInvalid");
    }
  });

  it("rejects 1899-02-30 (calendar-invalid AND out-of-range) — dateOfBirthInvalid wins", () => {
    // The primitive schema runs first, so the impossible day issue
    // surfaces as dateOfBirthInvalid; the range refinement is short-
    // circuited because dateOfBirth never gets parsed past `.refine`.
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "1899-02-30",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthInvalid");
    }
  });

  it("uses GUEST_BIRTH_DATE_MIN_ISO constant matching '1900-01-01'", () => {
    expect(GUEST_BIRTH_DATE_MIN_ISO).toBe("1900-01-01");
  });

  it("does not fail when dateOfBirth is omitted (optional field)", () => {
    const { dateOfBirth: _omit, ...rest } = VALID_INPUT;
    const result = createSchema.safeParse(rest);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dateOfBirth).toBeUndefined();
    }
  });
});

describe("isoDateToUtcDate — UTC midnight", () => {
  it("returns UTC midnight for a valid ISO date", () => {
    expect(isoDateToUtcDate("2000-02-29").toISOString()).toBe(
      "2000-02-29T00:00:00.000Z",
    );
    expect(isoDateToUtcDate("1900-01-01").toISOString()).toBe(
      "1900-01-01T00:00:00.000Z",
    );
  });
});

// =========================================================================
// documentType / documentNumber (Req 7.1)
// =========================================================================

describe("guestDocumentTypeSchema / guestDocumentNumberSchema — 1..32 (Req 7.1)", () => {
  it("accepts undefined / null / empty as undefined", () => {
    expect(guestDocumentTypeSchema.parse(undefined)).toBeUndefined();
    expect(guestDocumentNumberSchema.parse(null)).toBeUndefined();
    expect(guestDocumentTypeSchema.parse("")).toBeUndefined();
  });

  it.each([
    "PASSPORT",
    "ID_CARD",
    "1",
    "x".repeat(GUEST_DOCUMENT_MAX),
    "АА12345678", // cyrillic series
    "12 34 567890",
  ])("accepts valid document field: %s", (value) => {
    expect(guestDocumentTypeSchema.safeParse(value).success).toBe(true);
    expect(guestDocumentNumberSchema.safeParse(value).success).toBe(true);
  });

  it.each(["x".repeat(GUEST_DOCUMENT_MAX + 1), "PASS\u0000PORT", "PASS\nPORT"])(
    "rejects invalid document field: %s",
    (value) => {
      expect(guestDocumentTypeSchema.safeParse(value).success).toBe(false);
      expect(guestDocumentNumberSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("guestCitizenshipSchema — 1..80 (Req 7.1)", () => {
  it.each([
    "Kazakhstan",
    "Российская Федерация",
    "x".repeat(GUEST_CITIZENSHIP_MAX),
  ])("accepts valid citizenship: %s", (value) => {
    expect(guestCitizenshipSchema.safeParse(value).success).toBe(true);
  });

  it("rejects citizenship longer than max", () => {
    expect(
      guestCitizenshipSchema.safeParse("x".repeat(GUEST_CITIZENSHIP_MAX + 1))
        .success,
    ).toBe(false);
  });

  it("treats empty as undefined (optional)", () => {
    expect(guestCitizenshipSchema.parse("")).toBeUndefined();
  });
});

// =========================================================================
// Multi-error collapse
// =========================================================================

describe("makeCreateGuestSchema — error collapse (Req 7.4–7.7)", () => {
  it("collapses to one error per offending field", () => {
    const result = createSchema.safeParse({
      lastName: "",
      firstName: "",
      middleName: "x".repeat(GUEST_MIDDLE_NAME_MAX + 1),
      dateOfBirth: "not-a-date",
      documentType: "x".repeat(GUEST_DOCUMENT_MAX + 1),
      documentNumber: "x".repeat(GUEST_DOCUMENT_MAX + 1),
      citizenship: "x".repeat(GUEST_CITIZENSHIP_MAX + 1),
      phone: "not-a-phone",
      email: "not-an-email",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors).toEqual({
        lastName: "errors.guest.lastNameInvalid",
        firstName: "errors.guest.firstNameInvalid",
        middleName: "errors.guest.middleNameInvalid",
        dateOfBirth: "errors.guest.dateOfBirthInvalid",
        documentType: "errors.guest.documentTypeInvalid",
        documentNumber: "errors.guest.documentNumberInvalid",
        citizenship: "errors.guest.citizenshipInvalid",
        phone: "errors.guest.phoneInvalid",
        email: "errors.guest.emailInvalid",
      });
    }
  });

  it("returns dateOfBirthOutOfRange (not dateOfBirthInvalid) when date is valid but out of range", () => {
    const result = createSchema.safeParse({
      ...VALID_INPUT,
      dateOfBirth: "1899-12-31",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthOutOfRange");
    }
  });
});

// =========================================================================
// updateGuestSchema
// =========================================================================

describe("makeUpdateGuestSchema — id is required (Req 7.8)", () => {
  it("requires a UUID id", () => {
    const result = updateSchema.safeParse({
      ...VALID_INPUT,
      id: "not-a-uuid",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a UUID id and the same shape as create", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateSchema.safeParse({ ...VALID_INPUT, id });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.id).toBe(id);
    }
  });

  it("applies the same dateOfBirth range constraint as create", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateSchema.safeParse({
      ...VALID_INPUT,
      id,
      dateOfBirth: "2099-01-01",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.dateOfBirth).toBe("errors.guest.dateOfBirthOutOfRange");
    }
  });

  it("applies the same E.164 constraint as create (Req 7.7)", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateSchema.safeParse({
      ...VALID_INPUT,
      id,
      phone: "+0123456",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.phone).toBe("errors.guest.phoneInvalid");
    }
  });
});

// =========================================================================
// Localization (Req 12.13)
// =========================================================================

describe("localizeGuestError — fallback to ru (Req 12.13)", () => {
  it("returns ru by default", () => {
    const ru = localizeGuestError("errors.guest.phoneInvalid");
    expect(ru).toBe(
      localizeGuestError("errors.guest.phoneInvalid", GUEST_FALLBACK_LOCALE),
    );
  });

  it("supports kk and en for phoneInvalid (Req 7.7)", () => {
    expect(localizeGuestError("errors.guest.phoneInvalid", "en")).toMatch(
      /E\.164/i,
    );
    expect(localizeGuestError("errors.guest.phoneInvalid", "kk")).toMatch(
      /Телефон|E\.164/u,
    );
  });

  it("supports kk and en for dateOfBirthOutOfRange (Req 7.5)", () => {
    expect(
      localizeGuestError("errors.guest.dateOfBirthOutOfRange", "en"),
    ).toMatch(/1900-01-01|today/i);
    expect(
      localizeGuestError("errors.guest.dateOfBirthOutOfRange", "ru"),
    ).toMatch(/1900-01-01|сегодняш/u);
  });

  it("supports kk and en for emailInvalid (Req 7.6, 7.7)", () => {
    expect(localizeGuestError("errors.guest.emailInvalid", "en")).toMatch(
      /email/i,
    );
    expect(localizeGuestError("errors.guest.emailInvalid", "ru")).toMatch(
      /электронной почты/u,
    );
  });

  it("falls back to ru for an unknown key", () => {
    const unknownKey = "errors.guest.totallyNotAKey" as GuestErrorKey;
    expect(localizeGuestError(unknownKey, "en")).toBe(
      localizeGuestError("errors.guest.unknown", "ru"),
    );
  });
});

// =========================================================================
// FormData adapters
// =========================================================================

describe("shapeGuestInput / rawGuestFromFormData", () => {
  it("converts FormData fields into the schema-expected shape", () => {
    const form = new FormData();
    form.set("lastName", "Иванов");
    form.set("firstName", "Иван");
    form.set("middleName", "Иванович");
    form.set("dateOfBirth", "1990-05-20");
    form.set("documentType", "PASSPORT");
    form.set("documentNumber", "N12345678");
    form.set("citizenship", "Kazakhstan");
    form.set("phone", "+77001234567");
    form.set("email", "ivan@example.com");

    const raw = rawGuestFromFormData(form);
    const shaped = shapeGuestInput(raw);
    expect(shaped.lastName).toBe("Иванов");
    expect(shaped.firstName).toBe("Иван");
    expect(shaped.phone).toBe("+77001234567");
    expect(shaped.email).toBe("ivan@example.com");

    const result = createSchema.safeParse(shaped);
    expect(result.success).toBe(true);
  });

  it("returns undefined for missing fields (not empty string)", () => {
    const form = new FormData();
    const raw = rawGuestFromFormData(form);
    expect(raw.lastName).toBeUndefined();
    expect(raw.firstName).toBeUndefined();
    expect(raw.middleName).toBeUndefined();
    expect(raw.dateOfBirth).toBeUndefined();
    expect(raw.documentType).toBeUndefined();
    expect(raw.documentNumber).toBeUndefined();
    expect(raw.citizenship).toBeUndefined();
    expect(raw.phone).toBeUndefined();
    expect(raw.email).toBeUndefined();
    expect(raw.id).toBeUndefined();
  });

  it("propagates id field for updateGuestSchema use", () => {
    const form = new FormData();
    form.set("id", "00000000-0000-4000-8000-000000000000");
    const raw = rawGuestFromFormData(form);
    expect(raw.id).toBe("00000000-0000-4000-8000-000000000000");
  });

  it("preserves empty optional FormData fields as empty strings (schema normalizes)", () => {
    const form = new FormData();
    form.set("lastName", "Doe");
    form.set("firstName", "John");
    form.set("phone", "");
    form.set("email", "");
    form.set("dateOfBirth", "");

    const raw = rawGuestFromFormData(form);
    expect(raw.phone).toBe("");
    expect(raw.email).toBe("");
    expect(raw.dateOfBirth).toBe("");

    const result = createSchema.safeParse(shapeGuestInput(raw));
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phone).toBeUndefined();
      expect(result.data.email).toBeUndefined();
      expect(result.data.dateOfBirth).toBeUndefined();
    }
  });
});
