import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  HOTEL_NAME_MAX,
  HOTEL_NAME_MIN,
  TENANT_CURRENCY,
  fieldErrorsFromZod,
  hotelProfileSchema,
  localizeHotelProfileError,
} from "./hotel-profile-validation";

/**
 * Тесты валидации шага HOTEL_PROFILE (task 9.2, Req 18.5, 18.6, 12.11).
 */

describe("hotelProfileSchema (Req 18.5)", () => {
  const valid = {
    name: "Гостиница «Алтын»",
    timezone: "Asia/Almaty",
    defaultLocale: "ru",
  };

  it("принимает валидный профиль", () => {
    const r = hotelProfileSchema.safeParse(valid);
    expect(r.success).toBe(true);
  });

  it("обрезает крайние пробелы в названии", () => {
    const r = hotelProfileSchema.safeParse({ ...valid, name: "  Отель  " });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.name).toBe("Отель");
    }
  });

  it("отклоняет слишком короткое имя", () => {
    const r = hotelProfileSchema.safeParse({ ...valid, name: "A" });
    expect(r.success).toBe(false);
  });

  it("отклоняет имя длиннее максимума", () => {
    const r = hotelProfileSchema.safeParse({
      ...valid,
      name: "x".repeat(HOTEL_NAME_MAX + 1),
    });
    expect(r.success).toBe(false);
  });

  it("принимает граничные длины имени", () => {
    expect(
      hotelProfileSchema.safeParse({
        ...valid,
        name: "x".repeat(HOTEL_NAME_MIN),
      }).success,
    ).toBe(true);
    expect(
      hotelProfileSchema.safeParse({
        ...valid,
        name: "x".repeat(HOTEL_NAME_MAX),
      }).success,
    ).toBe(true);
  });

  it("отклоняет невалидный IANA timezone (Req 12.11)", () => {
    const r = hotelProfileSchema.safeParse({
      ...valid,
      timezone: "Mars/Phobos",
    });
    expect(r.success).toBe(false);
  });

  it("отклоняет пустой timezone", () => {
    const r = hotelProfileSchema.safeParse({ ...valid, timezone: "" });
    expect(r.success).toBe(false);
  });

  it("принимает валидные не-дефолтные таймзоны", () => {
    for (const tz of ["Europe/Moscow", "Asia/Aqtau", "UTC"]) {
      expect(
        hotelProfileSchema.safeParse({ ...valid, timezone: tz }).success,
      ).toBe(true);
    }
  });

  it("отклоняет язык вне перечисления ru/kk/en (Req 12.1)", () => {
    expect(
      hotelProfileSchema.safeParse({ ...valid, defaultLocale: "de" }).success,
    ).toBe(false);
  });

  it("принимает каждый поддерживаемый язык", () => {
    for (const loc of ["ru", "kk", "en"]) {
      expect(
        hotelProfileSchema.safeParse({ ...valid, defaultLocale: loc }).success,
      ).toBe(true);
    }
  });

  it("игнорирует переданную валюту (read-only, Req 18.5)", () => {
    const r = hotelProfileSchema.safeParse({ ...valid, currency: "USD" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect("currency" in r.data).toBe(false);
    }
  });
});

describe("константы шага", () => {
  it("дефолты соответствуют Req 18.5/12.11/12.1", () => {
    expect(DEFAULT_TIMEZONE).toBe("Asia/Almaty");
    expect(DEFAULT_LOCALE).toBe("ru");
    expect(TENANT_CURRENCY).toBe("KZT");
  });
});

describe("fieldErrorsFromZod", () => {
  it("маппит ошибки на поля", () => {
    const r = hotelProfileSchema.safeParse({
      name: "A",
      timezone: "nope",
      defaultLocale: "de",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errs = fieldErrorsFromZod(r.error);
      expect(errs.name).toBe("errors.onboarding.profile.nameInvalid");
      expect(errs.timezone).toBe("errors.onboarding.profile.timezoneInvalid");
      expect(errs.defaultLocale).toBe(
        "errors.onboarding.profile.localeInvalid",
      );
    }
  });
});

describe("localizeHotelProfileError (Req 12.13)", () => {
  it("возвращает локализованную строку", () => {
    expect(
      localizeHotelProfileError("errors.onboarding.profile.nameInvalid", "en"),
    ).toContain("Hotel name");
    expect(
      localizeHotelProfileError(
        "errors.onboarding.profile.timezoneInvalid",
        "kk",
      ),
    ).toContain("уақыт");
  });

  it("падает на ru при неизвестном языке", () => {
    expect(
      localizeHotelProfileError(
        "errors.onboarding.profile.localeInvalid",
        "fr" as never,
      ),
    ).toContain("язык");
  });
});
