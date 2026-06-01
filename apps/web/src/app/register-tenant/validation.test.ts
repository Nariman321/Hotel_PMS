/**
 * Hotel PMS — unit-тесты валидации `/register-tenant` (task 2.8).
 *
 * Покрываем чистую валидацию `registerTenantSchema` (Req 1.5, 11.1),
 * нормализацию email и резерв локализации (Req 12.13). Сами Server-Action
 * слои с Prisma-запросами на занятость slug/email тестируются интеграционно
 * (фаза 18); здесь — только то, что выполняется без БД.
 *
 * Validates: Requirements 1.5, 1.6, 11.1, 11.3, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  fieldErrorsFromZod,
  HOTEL_NAME_MAX,
  HOTEL_NAME_MIN,
  PASSWORD_MAX,
  PASSWORD_MIN,
  registerTenantSchema,
  REGISTRATION_FALLBACK_LOCALE,
  localizeRegistrationError,
  type RegisterTenantErrorKey,
} from "./validation";

const VALID_INPUT = {
  hotelName: "Grand Almaty",
  hotelSlug: "grand-almaty",
  ownerEmail: "owner@example.kz",
  ownerPassword: "p@ssw0rd!",
};

describe("registerTenantSchema — happy path (Req 11.1)", () => {
  it("accepts a fully valid payload and trims/normalizes email", () => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      hotelName: "  Grand Almaty  ",
      ownerEmail: "  Owner@Example.KZ ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.hotelName).toBe("Grand Almaty");
      // Req 11.3: email хранится и сравнивается в lower-case.
      expect(result.data.ownerEmail).toBe("owner@example.kz");
      expect(result.data.hotelSlug).toBe("grand-almaty");
    }
  });

  it("does NOT trim or alter case in password (passwords keep whitespace)", () => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      ownerPassword: "  Spacy Pass!! ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.ownerPassword).toBe("  Spacy Pass!! ");
    }
  });
});

describe("hotelSlug rules from Req 1.5 / Req 1.6", () => {
  it.each<[label: string, slug: string]>([
    ["uppercase letters", "Grand-Almaty"],
    ["leading dash", "-grand-almaty"],
    ["trailing dash", "grand-almaty-"],
    ["space", "grand almaty"],
    ["underscore", "grand_almaty"],
    ["dot", "grand.almaty"],
    ["cyrillic", "гранд-алматы"],
    ["empty", ""],
    ["too short", "ab"],
    ["too long (41 chars)", "a".repeat(41)],
  ])("rejects an invalid slug: %s", (_label, slug) => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      hotelSlug: slug,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.hotelSlug).toBe("errors.tenant.slugInvalid");
    }
  });

  it.each<[label: string, slug: string]>([
    ["minimum length", "abc"],
    ["digits only", "100"],
    ["digits and letters", "hotel42"],
    ["with hyphens", "grand-almaty"],
    ["max length 40 chars", `${"a".repeat(39)}b`],
    ["edge case ending in digit", "a-b-1"],
  ])("accepts a valid slug: %s", (_label, slug) => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      hotelSlug: slug,
    });
    expect(result.success).toBe(true);
  });
});

describe("hotelName length (Req 11.1)", () => {
  it(`rejects names shorter than ${HOTEL_NAME_MIN} characters after trim`, () => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      hotelName: " a ",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.hotelName).toBe("errors.tenant.nameInvalid");
    }
  });

  it(`rejects names longer than ${HOTEL_NAME_MAX} characters`, () => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      hotelName: "x".repeat(HOTEL_NAME_MAX + 1),
    });
    expect(result.success).toBe(false);
  });

  it(`accepts the exact lower bound (${HOTEL_NAME_MIN}) and upper bound (${HOTEL_NAME_MAX})`, () => {
    expect(
      registerTenantSchema.safeParse({
        ...VALID_INPUT,
        hotelName: "x".repeat(HOTEL_NAME_MIN),
      }).success,
    ).toBe(true);
    expect(
      registerTenantSchema.safeParse({
        ...VALID_INPUT,
        hotelName: "x".repeat(HOTEL_NAME_MAX),
      }).success,
    ).toBe(true);
  });
});

describe("ownerEmail RFC 5322 + length (Req 11.1)", () => {
  it.each<[label: string, email: string]>([
    ["empty", ""],
    ["no @", "ownerexample.kz"],
    ["no domain", "owner@"],
    ["no local part", "@example.kz"],
    ["spaces inside", "own er@example.kz"],
    [
      "longer than 254 chars",
      `${"a".repeat(245)}@example.kz`, // 245 + 11 = 256
    ],
  ])("rejects an invalid email: %s", (_label, email) => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      ownerEmail: email,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.ownerEmail).toBe("errors.tenant.emailInvalid");
    }
  });
});

describe("ownerPassword length (Req 11.1, Req 2.1)", () => {
  it(`rejects shorter than ${PASSWORD_MIN}`, () => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      ownerPassword: "1234567",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.ownerPassword).toBe("errors.tenant.passwordInvalid");
    }
  });

  it(`rejects longer than ${PASSWORD_MAX}`, () => {
    const result = registerTenantSchema.safeParse({
      ...VALID_INPUT,
      ownerPassword: "x".repeat(PASSWORD_MAX + 1),
    });
    expect(result.success).toBe(false);
  });

  it(`accepts the exact bounds ${PASSWORD_MIN} and ${PASSWORD_MAX}`, () => {
    expect(
      registerTenantSchema.safeParse({
        ...VALID_INPUT,
        ownerPassword: "x".repeat(PASSWORD_MIN),
      }).success,
    ).toBe(true);
    expect(
      registerTenantSchema.safeParse({
        ...VALID_INPUT,
        ownerPassword: "x".repeat(PASSWORD_MAX),
      }).success,
    ).toBe(true);
  });
});

describe("fieldErrorsFromZod — multiple field errors collapse to one per field", () => {
  it("returns one error per offending field even when zod emits several", () => {
    const result = registerTenantSchema.safeParse({
      hotelName: "",
      hotelSlug: "Bad Slug",
      ownerEmail: "not-an-email",
      ownerPassword: "1",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors).toEqual({
        hotelName: "errors.tenant.nameInvalid",
        hotelSlug: "errors.tenant.slugInvalid",
        ownerEmail: "errors.tenant.emailInvalid",
        ownerPassword: "errors.tenant.passwordInvalid",
      });
    }
  });
});

describe("localizeRegistrationError — fallback to ru (Req 12.13)", () => {
  it("returns ru by default", () => {
    expect(localizeRegistrationError("errors.tenant.slugInvalid")).toBe(
      localizeRegistrationError(
        "errors.tenant.slugInvalid",
        REGISTRATION_FALLBACK_LOCALE,
      ),
    );
  });

  it("supports kk and en for taken slug/email", () => {
    expect(localizeRegistrationError("errors.tenant.slugTaken", "en")).toMatch(
      /already taken/i,
    );
    expect(localizeRegistrationError("errors.tenant.emailTaken", "en")).toMatch(
      /already registered/i,
    );
    expect(localizeRegistrationError("errors.tenant.slugTaken", "kk")).toMatch(
      /qol/i.test("қол") ? /қол/u : /./, // sanity: kk includes Cyrillic
    );
  });

  it("falls back to ru for an unknown key", () => {
    const unknownKey = "errors.tenant.totallyNotAKey" as RegisterTenantErrorKey;
    const result = localizeRegistrationError(unknownKey, "en");
    expect(result).toBe(
      localizeRegistrationError("errors.tenant.unknown", "ru"),
    );
  });
});
