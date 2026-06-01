import { describe, expect, it } from "vitest";

import {
  fieldErrorsFromZod,
  localizeOnboardingRoomTypeError,
  onboardingRoomTypeSchema,
} from "./room-types-validation";

/**
 * Тесты валидации шага ROOM_TYPES (task 9.3, Req 18.7, 3.2).
 */

const valid = {
  code: "STD_DBL",
  nameLocale: "ru",
  name: "Стандарт двухместный",
  description: undefined,
  baseCapacity: 2,
  bedType: "DOUBLE",
};

describe("onboardingRoomTypeSchema (Req 18.7)", () => {
  it("принимает валидную категорию с названием на одном языке", () => {
    expect(onboardingRoomTypeSchema.safeParse(valid).success).toBe(true);
  });

  it("допускает название на казахском (один язык, не обязательно ru)", () => {
    const r = onboardingRoomTypeSchema.safeParse({
      ...valid,
      nameLocale: "kk",
      name: "Стандарт қос орынды",
    });
    expect(r.success).toBe(true);
  });

  it("допускает название только на английском", () => {
    const r = onboardingRoomTypeSchema.safeParse({
      ...valid,
      nameLocale: "en",
      name: "Standard Double",
    });
    expect(r.success).toBe(true);
  });

  it("отклоняет пустое название", () => {
    expect(
      onboardingRoomTypeSchema.safeParse({ ...valid, name: "   " }).success,
    ).toBe(false);
  });

  it("отклоняет некорректный язык названия", () => {
    expect(
      onboardingRoomTypeSchema.safeParse({ ...valid, nameLocale: "de" })
        .success,
    ).toBe(false);
  });

  it("отклоняет некорректный code", () => {
    expect(
      onboardingRoomTypeSchema.safeParse({ ...valid, code: "std dbl" }).success,
    ).toBe(false);
  });

  it("нормализует пустое описание к undefined", () => {
    const r = onboardingRoomTypeSchema.safeParse({ ...valid, description: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.description).toBeUndefined();
    }
  });

  it("принимает описание на том же языке", () => {
    const r = onboardingRoomTypeSchema.safeParse({
      ...valid,
      description: "Уютный номер с видом на город.",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.description).toContain("Уютный");
    }
  });

  it("отклоняет вместимость вне диапазона", () => {
    expect(
      onboardingRoomTypeSchema.safeParse({ ...valid, baseCapacity: 0 }).success,
    ).toBe(false);
    expect(
      onboardingRoomTypeSchema.safeParse({ ...valid, baseCapacity: 11 })
        .success,
    ).toBe(false);
  });

  it("отклоняет неизвестный тип кровати", () => {
    expect(
      onboardingRoomTypeSchema.safeParse({ ...valid, bedType: "WATERBED" })
        .success,
    ).toBe(false);
  });
});

describe("fieldErrorsFromZod", () => {
  it("маппит ошибки на поля", () => {
    const r = onboardingRoomTypeSchema.safeParse({
      code: "bad code",
      nameLocale: "de",
      name: "",
      description: undefined,
      baseCapacity: 99,
      bedType: "NOPE",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errs = fieldErrorsFromZod(r.error);
      expect(errs.code).toBe("errors.onboarding.roomType.codeInvalid");
      expect(errs.nameLocale).toBe(
        "errors.onboarding.roomType.nameLocaleInvalid",
      );
      expect(errs.name).toBe("errors.onboarding.roomType.nameInvalid");
      expect(errs.baseCapacity).toBe(
        "errors.onboarding.roomType.capacityInvalid",
      );
      expect(errs.bedType).toBe("errors.onboarding.roomType.bedTypeInvalid");
    }
  });
});

describe("localizeOnboardingRoomTypeError (Req 12.13)", () => {
  it("локализует и падает на ru", () => {
    expect(
      localizeOnboardingRoomTypeError(
        "errors.onboarding.roomType.needAtLeastOne",
        "en",
      ),
    ).toContain("at least one");
    expect(
      localizeOnboardingRoomTypeError(
        "errors.onboarding.roomType.needAtLeastOne",
        "fr" as never,
      ),
    ).toContain("хотя бы одну");
  });
});
