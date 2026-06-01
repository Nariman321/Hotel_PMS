import { describe, expect, it } from "vitest";

import {
  BASE_RATE_PLAN_DAY_DELTA,
  baseRatePlanSchema,
  deriveValidToIso,
  fieldErrorsFromZod,
  isStartNotAfterToday,
  localizeBaseRatePlanError,
} from "./base-rate-plan-validation";

/**
 * Тесты валидации шага BASE_RATE_PLAN (task 9.5, Req 18.12, 8.1).
 */

const validUuid = "22222222-2222-2222-2222-222222222222";
const valid = {
  roomTypeId: validUuid,
  name: "Базовый тариф",
  validFrom: "2026-01-01",
  pricePerNight: "15000.00",
};

describe("baseRatePlanSchema (Req 18.12, 8.1)", () => {
  it("принимает валидный базовый тариф", () => {
    expect(baseRatePlanSchema.safeParse(valid).success).toBe(true);
  });

  it("отклоняет некорректный roomTypeId", () => {
    expect(
      baseRatePlanSchema.safeParse({ ...valid, roomTypeId: "nope" }).success,
    ).toBe(false);
  });

  it("отклоняет пустое имя", () => {
    expect(baseRatePlanSchema.safeParse({ ...valid, name: "  " }).success).toBe(
      false,
    );
  });

  it("отклоняет несуществующую дату", () => {
    expect(
      baseRatePlanSchema.safeParse({ ...valid, validFrom: "2026-02-30" })
        .success,
    ).toBe(false);
  });

  it("отклоняет цену 0 и отрицательную", () => {
    expect(
      baseRatePlanSchema.safeParse({ ...valid, pricePerNight: "0" }).success,
    ).toBe(false);
    expect(
      baseRatePlanSchema.safeParse({ ...valid, pricePerNight: "-5" }).success,
    ).toBe(false);
  });

  it("отклоняет цену с тремя знаками", () => {
    expect(
      baseRatePlanSchema.safeParse({ ...valid, pricePerNight: "100.999" })
        .success,
    ).toBe(false);
  });
});

describe("deriveValidToIso (365-дневный диапазон, Req 18.12 ∩ 8.2)", () => {
  it("validTo = validFrom + 364 дня", () => {
    expect(deriveValidToIso("2026-01-01")).toBe("2026-12-31"); // 2026 не високосный
  });

  it("учитывает високосный год", () => {
    // 2028 високосный: 2028-01-01 + 364 = 2028-12-30
    expect(deriveValidToIso("2028-01-01")).toBe("2028-12-30");
  });

  it("дельта равна 364", () => {
    expect(BASE_RATE_PLAN_DAY_DELTA).toBe(364);
  });
});

describe("isStartNotAfterToday (Req 18.12)", () => {
  it("прошлая дата начала допустима", () => {
    expect(isStartNotAfterToday("2026-01-01", "2026-05-30")).toBe(true);
  });

  it("сегодня допустимо", () => {
    expect(isStartNotAfterToday("2026-05-30", "2026-05-30")).toBe(true);
  });

  it("будущая дата начала недопустима", () => {
    expect(isStartNotAfterToday("2026-06-01", "2026-05-30")).toBe(false);
  });
});

describe("fieldErrorsFromZod", () => {
  it("маппит ошибки на поля", () => {
    const r = baseRatePlanSchema.safeParse({
      roomTypeId: "nope",
      name: "",
      validFrom: "bad",
      pricePerNight: "0",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errs = fieldErrorsFromZod(r.error);
      expect(errs.roomTypeId).toBe(
        "errors.onboarding.ratePlan.roomTypeInvalid",
      );
      expect(errs.name).toBe("errors.onboarding.ratePlan.nameInvalid");
      expect(errs.validFrom).toBe("errors.onboarding.ratePlan.dateInvalid");
      expect(errs.pricePerNight).toBe(
        "errors.onboarding.ratePlan.priceOutOfRange",
      );
    }
  });
});

describe("localizeBaseRatePlanError (Req 12.13)", () => {
  it("локализует и падает на ru", () => {
    expect(
      localizeBaseRatePlanError(
        "errors.onboarding.ratePlan.startInFuture",
        "en",
      ),
    ).toContain("no later than today");
    expect(
      localizeBaseRatePlanError(
        "errors.onboarding.ratePlan.needAtLeastOne",
        "fr" as never,
      ),
    ).toContain("хотя бы один");
  });
});
