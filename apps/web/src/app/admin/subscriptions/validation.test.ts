/**
 * Hotel PMS — unit-тесты валидации Subscription_Plan (task 3.7).
 *
 * Покрываем чистую валидацию create/update/assign схем (Req 11.4, 11.6),
 * маппинг ошибок и резерв локализации (Req 12.13). Server Action слой с
 * Prisma тестируется интеграционно (фаза 18); здесь — только без БД.
 *
 * Validates: Requirements 11.4, 11.6, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  assignPlanSchema,
  createSubscriptionPlanSchema,
  fieldErrorsFromZod,
  localizeSubscriptionPlanError,
  PLAN_NAME_MAX,
  PLAN_NAME_MIN,
  PLAN_PRICE_MAX,
  PLAN_ROOM_LIMIT_MAX,
  PLAN_ROOM_LIMIT_MIN,
  PLAN_USER_LIMIT_MAX,
  PLAN_USER_LIMIT_MIN,
  rawSubscriptionPlanFromFormData,
  shapeSubscriptionPlanInput,
  SUBSCRIPTION_PLAN_FALLBACK_LOCALE,
  updateSubscriptionPlanSchema,
  type SubscriptionPlanErrorKey,
} from "./validation";

const VALID = {
  name: "Standard",
  userLimit: 10,
  roomLimit: 50,
  monthlyPriceKzt: 25000,
  isActive: true,
};

const VALID_UUID = "11111111-1111-4111-8111-111111111111";

// =========================================================================
// createSubscriptionPlanSchema — happy path
// =========================================================================

describe("createSubscriptionPlanSchema — happy path (Req 11.4)", () => {
  it("accepts a fully valid plan", () => {
    expect(createSubscriptionPlanSchema.safeParse(VALID).success).toBe(true);
  });

  it("accepts price of 0 (free plan)", () => {
    expect(
      createSubscriptionPlanSchema.safeParse({ ...VALID, monthlyPriceKzt: 0 })
        .success,
    ).toBe(true);
  });

  it("accepts isActive false", () => {
    expect(
      createSubscriptionPlanSchema.safeParse({ ...VALID, isActive: false })
        .success,
    ).toBe(true);
  });
});

// =========================================================================
// name (Req 11.4: 2..60)
// =========================================================================

describe("plan name — 2..60 chars, no control chars", () => {
  it.each<[label: string, value: string]>([
    ["min length 2", "ab"],
    ["max length 60", "x".repeat(PLAN_NAME_MAX)],
    ["cyrillic", "Базовый"],
    ["with spaces", "Pro Plus"],
  ])("accepts %s", (_label, value) => {
    expect(
      createSubscriptionPlanSchema.safeParse({ ...VALID, name: value }).success,
    ).toBe(true);
  });

  it.each<[label: string, value: string]>([
    ["empty", ""],
    ["one char", "x"],
    ["too long", "x".repeat(PLAN_NAME_MAX + 1)],
    ["whitespace only", "   "],
    ["control char", "Plan\u0000"],
  ])("rejects %s", (_label, value) => {
    expect(
      createSubscriptionPlanSchema.safeParse({ ...VALID, name: value }).success,
    ).toBe(false);
  });

  it("trims before length check", () => {
    const result = createSubscriptionPlanSchema.safeParse({
      ...VALID,
      name: "  Pro  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Pro");
    }
  });

  it("respects PLAN_NAME_MIN constant", () => {
    expect(PLAN_NAME_MIN).toBe(2);
  });
});

// =========================================================================
// userLimit / roomLimit (1..10000)
// =========================================================================

describe("userLimit / roomLimit — integer 1..10000", () => {
  it.each<[field: "userLimit" | "roomLimit", value: number, ok: boolean]>([
    ["userLimit", PLAN_USER_LIMIT_MIN, true],
    ["userLimit", PLAN_USER_LIMIT_MAX, true],
    ["userLimit", 0, false],
    ["userLimit", -1, false],
    ["userLimit", PLAN_USER_LIMIT_MAX + 1, false],
    ["userLimit", 1.5, false],
    ["roomLimit", PLAN_ROOM_LIMIT_MIN, true],
    ["roomLimit", PLAN_ROOM_LIMIT_MAX, true],
    ["roomLimit", 0, false],
    ["roomLimit", PLAN_ROOM_LIMIT_MAX + 1, false],
    ["roomLimit", 2.5, false],
  ])("%s=%i → ok=%s", (field, value, ok) => {
    expect(
      createSubscriptionPlanSchema.safeParse({ ...VALID, [field]: value })
        .success,
    ).toBe(ok);
  });
});

// =========================================================================
// monthlyPriceKzt (0..9 999 999)
// =========================================================================

describe("monthlyPriceKzt — integer 0..9 999 999", () => {
  it.each<[value: number, ok: boolean]>([
    [0, true],
    [1, true],
    [PLAN_PRICE_MAX, true],
    [-1, false],
    [PLAN_PRICE_MAX + 1, false],
    [100.5, false],
  ])("price=%i → ok=%s", (value, ok) => {
    expect(
      createSubscriptionPlanSchema.safeParse({
        ...VALID,
        monthlyPriceKzt: value,
      }).success,
    ).toBe(ok);
  });
});

// =========================================================================
// updateSubscriptionPlanSchema — id
// =========================================================================

describe("updateSubscriptionPlanSchema — requires UUID id", () => {
  it("accepts a valid UUID id", () => {
    expect(
      updateSubscriptionPlanSchema.safeParse({ ...VALID, id: VALID_UUID })
        .success,
    ).toBe(true);
  });

  it.each(["", "not-a-uuid", "123"])("rejects invalid id %s", (id) => {
    expect(
      updateSubscriptionPlanSchema.safeParse({ ...VALID, id }).success,
    ).toBe(false);
  });
});

// =========================================================================
// assignPlanSchema (Req 11.6)
// =========================================================================

describe("assignPlanSchema — two UUIDs (Req 11.6)", () => {
  it("accepts two valid UUIDs", () => {
    expect(
      assignPlanSchema.safeParse({
        tenantId: VALID_UUID,
        subscriptionPlanId: "22222222-2222-4222-8222-222222222222",
      }).success,
    ).toBe(true);
  });

  it("rejects a non-UUID tenantId", () => {
    expect(
      assignPlanSchema.safeParse({
        tenantId: "x",
        subscriptionPlanId: VALID_UUID,
      }).success,
    ).toBe(false);
  });

  it("rejects a missing subscriptionPlanId", () => {
    expect(assignPlanSchema.safeParse({ tenantId: VALID_UUID }).success).toBe(
      false,
    );
  });
});

// =========================================================================
// fieldErrorsFromZod
// =========================================================================

describe("fieldErrorsFromZod — maps issues to field keys", () => {
  it("maps name issue", () => {
    const result = createSubscriptionPlanSchema.safeParse({
      ...VALID,
      name: "",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).name).toBe(
        "errors.subscriptionPlan.nameInvalid",
      );
    }
  });

  it("maps roomLimit and userLimit issues", () => {
    const result = createSubscriptionPlanSchema.safeParse({
      ...VALID,
      roomLimit: 0,
      userLimit: 99999,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.roomLimit).toBe("errors.subscriptionPlan.roomLimitInvalid");
      expect(errors.userLimit).toBe("errors.subscriptionPlan.userLimitInvalid");
    }
  });

  it("maps price issue", () => {
    const result = createSubscriptionPlanSchema.safeParse({
      ...VALID,
      monthlyPriceKzt: -5,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).monthlyPriceKzt).toBe(
        "errors.subscriptionPlan.priceInvalid",
      );
    }
  });
});

// =========================================================================
// shapeSubscriptionPlanInput
// =========================================================================

describe("shapeSubscriptionPlanInput — FormData coercion", () => {
  it("coerces numeric strings to numbers", () => {
    const shaped = shapeSubscriptionPlanInput({
      name: "Std",
      userLimit: "10",
      roomLimit: "50",
      monthlyPriceKzt: "25000",
      isActive: "on",
    });
    expect(shaped.userLimit).toBe(10);
    expect(shaped.roomLimit).toBe(50);
    expect(shaped.monthlyPriceKzt).toBe(25000);
    expect(shaped.isActive).toBe(true);
  });

  it("maps empty numeric string to NaN (→ schema rejects)", () => {
    const shaped = shapeSubscriptionPlanInput({
      name: "Std",
      userLimit: "",
      roomLimit: "50",
      monthlyPriceKzt: "0",
      isActive: undefined,
    });
    expect(Number.isNaN(shaped.userLimit as number)).toBe(true);
    expect(shaped.isActive).toBe(false);
  });

  it.each<[raw: unknown, expected: boolean]>([
    ["on", true],
    ["true", true],
    ["1", true],
    [true, true],
    [undefined, false],
    ["off", false],
    ["", false],
  ])("isActive raw=%s → %s", (raw, expected) => {
    expect(
      shapeSubscriptionPlanInput({ name: "x", isActive: raw }).isActive,
    ).toBe(expected);
  });

  it("full pipeline: shape → schema accepts", () => {
    const shaped = shapeSubscriptionPlanInput({
      name: "Standard",
      userLimit: "10",
      roomLimit: "50",
      monthlyPriceKzt: "25000",
      isActive: "on",
    });
    expect(createSubscriptionPlanSchema.safeParse(shaped).success).toBe(true);
  });
});

// =========================================================================
// rawSubscriptionPlanFromFormData
// =========================================================================

describe("rawSubscriptionPlanFromFormData — FormData parsing", () => {
  it("reads all fields; checkbox present → isActive defined", () => {
    const fd = new FormData();
    fd.set("id", VALID_UUID);
    fd.set("name", "Pro");
    fd.set("userLimit", "20");
    fd.set("roomLimit", "100");
    fd.set("monthlyPriceKzt", "50000");
    fd.set("isActive", "on");
    const raw = rawSubscriptionPlanFromFormData(fd);
    expect(raw.id).toBe(VALID_UUID);
    expect(raw.name).toBe("Pro");
    expect(raw.userLimit).toBe("20");
    expect(raw.isActive).toBe("on");
  });

  it("absent checkbox → isActive undefined (treated as false later)", () => {
    const fd = new FormData();
    fd.set("name", "Pro");
    const raw = rawSubscriptionPlanFromFormData(fd);
    expect(raw.isActive).toBeUndefined();
    expect(shapeSubscriptionPlanInput(raw).isActive).toBe(false);
  });
});

// =========================================================================
// localizeSubscriptionPlanError — i18n fallback (Req 12.13)
// =========================================================================

describe("localizeSubscriptionPlanError — fallback на ru (Req 12.13)", () => {
  const KEYS: SubscriptionPlanErrorKey[] = [
    "errors.subscriptionPlan.nameInvalid",
    "errors.subscriptionPlan.userLimitInvalid",
    "errors.subscriptionPlan.roomLimitInvalid",
    "errors.subscriptionPlan.priceInvalid",
    "errors.subscriptionPlan.notFound",
    "errors.subscriptionPlan.tenantNotFound",
    "errors.subscriptionPlan.planInactive",
    "errors.subscriptionPlan.unknown",
  ];

  it("has ru/kk/en for every key", () => {
    for (const key of KEYS) {
      expect(localizeSubscriptionPlanError(key, "ru").length).toBeGreaterThan(
        0,
      );
      expect(localizeSubscriptionPlanError(key, "kk").length).toBeGreaterThan(
        0,
      );
      expect(localizeSubscriptionPlanError(key, "en").length).toBeGreaterThan(
        0,
      );
    }
  });

  it("defaults to ru when locale omitted", () => {
    expect(
      localizeSubscriptionPlanError("errors.subscriptionPlan.unknown"),
    ).toBe(
      localizeSubscriptionPlanError("errors.subscriptionPlan.unknown", "ru"),
    );
  });

  it("falls back to ru for an unknown locale", () => {
    const ru = localizeSubscriptionPlanError(
      "errors.subscriptionPlan.notFound",
      "ru",
    );
    expect(
      // @ts-expect-error — намеренно невалидный locale.
      localizeSubscriptionPlanError("errors.subscriptionPlan.notFound", "de"),
    ).toBe(ru);
  });

  it("falls back to unknown(ru) for an unknown key", () => {
    const fallback = localizeSubscriptionPlanError(
      "errors.subscriptionPlan.unknown",
      "ru",
    );
    expect(
      // @ts-expect-error — намеренно невалидный ключ.
      localizeSubscriptionPlanError("errors.subscriptionPlan.nope", "en"),
    ).toBe(fallback);
  });

  it("exposes ru as the fallback locale constant", () => {
    expect(SUBSCRIPTION_PLAN_FALLBACK_LOCALE).toBe("ru");
  });

  it("ru/kk/en differ for nameInvalid (real translations)", () => {
    const ru = localizeSubscriptionPlanError(
      "errors.subscriptionPlan.nameInvalid",
      "ru",
    );
    const kk = localizeSubscriptionPlanError(
      "errors.subscriptionPlan.nameInvalid",
      "kk",
    );
    const en = localizeSubscriptionPlanError(
      "errors.subscriptionPlan.nameInvalid",
      "en",
    );
    expect(new Set([ru, kk, en]).size).toBe(3);
  });
});
