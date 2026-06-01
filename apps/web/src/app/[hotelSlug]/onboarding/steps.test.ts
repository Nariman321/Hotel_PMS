import { describe, expect, it } from "vitest";

import {
  ONBOARDING_STEP_KEYS,
  REQUIRED_STEP_KEYS,
  type SetupProgress,
  canReenterWizard,
  completedRequiredCount,
  firstIncompleteStep,
  firstIncompleteStepIndex,
  isOnboardingComplete,
  isOnboardingStepKey,
  isStepReachable,
  resolveCurrentStep,
  shouldAutoOpenWizard,
  shouldShowCompletionScreen,
  stepStatus,
} from "./steps";

/**
 * Тесты чистой логики Onboarding_Wizard (task 9.1, Req 18.1, 18.3, 18.4,
 * 18.14, 18.15). Покрывают авто-открытие, повторный вход, разрешение
 * текущего шага и достижимость шагов.
 */

/** Все флаги в одно значение. */
function progress(value: boolean): SetupProgress {
  return {
    HOTEL_PROFILE: value,
    ROOM_TYPES: value,
    ROOMS: value,
    BASE_RATE_PLAN: value,
    STAFF_USERS: value,
  };
}

/** Частичное переопределение поверх «всё false». */
function withFlags(overrides: Partial<SetupProgress>): SetupProgress {
  return { ...progress(false), ...overrides };
}

describe("onboarding step keys", () => {
  it("идут в порядке Req 18.3", () => {
    expect(ONBOARDING_STEP_KEYS).toEqual([
      "HOTEL_PROFILE",
      "ROOM_TYPES",
      "ROOMS",
      "BASE_RATE_PLAN",
      "STAFF_USERS",
    ]);
  });

  it("обязательные шаги — первые четыре, без STAFF_USERS", () => {
    expect(REQUIRED_STEP_KEYS).toEqual([
      "HOTEL_PROFILE",
      "ROOM_TYPES",
      "ROOMS",
      "BASE_RATE_PLAN",
    ]);
    expect(REQUIRED_STEP_KEYS as readonly string[]).not.toContain(
      "STAFF_USERS",
    );
  });
});

describe("isOnboardingStepKey", () => {
  it("принимает валидные ключи", () => {
    for (const key of ONBOARDING_STEP_KEYS) {
      expect(isOnboardingStepKey(key)).toBe(true);
    }
  });

  it("отклоняет мусор", () => {
    expect(isOnboardingStepKey("nope")).toBe(false);
    expect(isOnboardingStepKey("")).toBe(false);
    expect(isOnboardingStepKey(null)).toBe(false);
    expect(isOnboardingStepKey(undefined)).toBe(false);
  });
});

describe("isOnboardingComplete (Req 18.15)", () => {
  it("true когда все четыре обязательных флага true (даже если STAFF_USERS false)", () => {
    expect(
      isOnboardingComplete(
        withFlags({
          HOTEL_PROFILE: true,
          ROOM_TYPES: true,
          ROOMS: true,
          BASE_RATE_PLAN: true,
        }),
      ),
    ).toBe(true);
  });

  it("false если хотя бы один обязательный флаг false", () => {
    expect(
      isOnboardingComplete(
        withFlags({
          HOTEL_PROFILE: true,
          ROOM_TYPES: true,
          ROOMS: true,
          BASE_RATE_PLAN: false,
        }),
      ),
    ).toBe(false);
  });

  it("STAFF_USERS не влияет на завершённость", () => {
    const base = {
      HOTEL_PROFILE: true,
      ROOM_TYPES: true,
      ROOMS: true,
      BASE_RATE_PLAN: true,
    };
    expect(
      isOnboardingComplete(withFlags({ ...base, STAFF_USERS: false })),
    ).toBe(true);
    expect(
      isOnboardingComplete(withFlags({ ...base, STAFF_USERS: true })),
    ).toBe(true);
  });
});

describe("shouldAutoOpenWizard (Req 18.3)", () => {
  it("true только на полностью свежем тенанте (все обязательные false)", () => {
    expect(shouldAutoOpenWizard(progress(false))).toBe(true);
  });

  it("false если хотя бы один обязательный флаг уже true", () => {
    expect(shouldAutoOpenWizard(withFlags({ HOTEL_PROFILE: true }))).toBe(
      false,
    );
  });

  it("STAFF_USERS=true в одиночку не блокирует авто-открытие? нет — Req 18.3 смотрит только на четыре обязательных", () => {
    // Все обязательные false, STAFF_USERS true → по Req 18.3 условие
    // авто-открытия смотрит лишь на четыре обязательных флага.
    expect(shouldAutoOpenWizard(withFlags({ STAFF_USERS: true }))).toBe(true);
  });
});

describe("canReenterWizard (Req 18.4)", () => {
  it("true пока хотя бы один обязательный флаг false", () => {
    expect(canReenterWizard(withFlags({ HOTEL_PROFILE: true }))).toBe(true);
  });

  it("false когда онбординг завершён", () => {
    expect(
      canReenterWizard(
        withFlags({
          HOTEL_PROFILE: true,
          ROOM_TYPES: true,
          ROOMS: true,
          BASE_RATE_PLAN: true,
        }),
      ),
    ).toBe(false);
  });
});

describe("firstIncompleteStep / index (Req 18.14)", () => {
  it("свежий тенант → HOTEL_PROFILE (индекс 0)", () => {
    expect(firstIncompleteStepIndex(progress(false))).toBe(0);
    expect(firstIncompleteStep(progress(false))).toBe("HOTEL_PROFILE");
  });

  it("первые два готовы → ROOMS", () => {
    const p = withFlags({ HOTEL_PROFILE: true, ROOM_TYPES: true });
    expect(firstIncompleteStep(p)).toBe("ROOMS");
  });

  it("все пять готовы → null (за концом)", () => {
    expect(firstIncompleteStep(progress(true))).toBeNull();
    expect(firstIncompleteStepIndex(progress(true))).toBe(
      ONBOARDING_STEP_KEYS.length,
    );
  });

  it("четыре обязательных готовы, STAFF_USERS false → STAFF_USERS", () => {
    const p = withFlags({
      HOTEL_PROFILE: true,
      ROOM_TYPES: true,
      ROOMS: true,
      BASE_RATE_PLAN: true,
    });
    expect(firstIncompleteStep(p)).toBe("STAFF_USERS");
  });
});

describe("isStepReachable (Req 18.3 последовательность)", () => {
  it("завершённый шаг всегда достижим для пересмотра", () => {
    const p = withFlags({ HOTEL_PROFILE: true, ROOM_TYPES: true });
    expect(isStepReachable(p, "HOTEL_PROFILE")).toBe(true);
    expect(isStepReachable(p, "ROOM_TYPES")).toBe(true);
  });

  it("текущий первый незавершённый достижим", () => {
    const p = withFlags({ HOTEL_PROFILE: true });
    expect(isStepReachable(p, "ROOM_TYPES")).toBe(true);
  });

  it("будущий незавершённый шаг заблокирован", () => {
    const p = withFlags({ HOTEL_PROFILE: true });
    expect(isStepReachable(p, "ROOMS")).toBe(false);
    expect(isStepReachable(p, "BASE_RATE_PLAN")).toBe(false);
  });
});

describe("resolveCurrentStep", () => {
  it("без ?step — первый незавершённый", () => {
    const p = withFlags({ HOTEL_PROFILE: true });
    expect(resolveCurrentStep(p, null)).toBe("ROOM_TYPES");
  });

  it("валидный достижимый ?step уважается", () => {
    const p = withFlags({ HOTEL_PROFILE: true, ROOM_TYPES: true });
    // HOTEL_PROFILE завершён → можно пересмотреть.
    expect(resolveCurrentStep(p, "HOTEL_PROFILE")).toBe("HOTEL_PROFILE");
  });

  it("недостижимый ?step игнорируется → первый незавершённый", () => {
    const p = withFlags({ HOTEL_PROFILE: true });
    expect(resolveCurrentStep(p, "BASE_RATE_PLAN")).toBe("ROOM_TYPES");
  });

  it("мусорный ?step игнорируется", () => {
    expect(resolveCurrentStep(progress(false), "garbage")).toBe(
      "HOTEL_PROFILE",
    );
  });

  it("всё завершено → последний шаг (STAFF_USERS)", () => {
    expect(resolveCurrentStep(progress(true), null)).toBe("STAFF_USERS");
  });
});

describe("stepStatus", () => {
  it("done / current / locked", () => {
    const p = withFlags({ HOTEL_PROFILE: true });
    expect(stepStatus(p, "HOTEL_PROFILE", "ROOM_TYPES")).toBe("done");
    expect(stepStatus(p, "ROOM_TYPES", "ROOM_TYPES")).toBe("current");
    expect(stepStatus(p, "ROOMS", "ROOM_TYPES")).toBe("locked");
  });
});

describe("completedRequiredCount", () => {
  it("считает только обязательные", () => {
    expect(completedRequiredCount(progress(false))).toBe(0);
    expect(
      completedRequiredCount(
        withFlags({ HOTEL_PROFILE: true, ROOM_TYPES: true, STAFF_USERS: true }),
      ),
    ).toBe(2);
    expect(completedRequiredCount(progress(true))).toBe(4);
  });
});

describe("shouldShowCompletionScreen (task 9.7, Req 18.14, 18.15)", () => {
  const requiredDone = {
    HOTEL_PROFILE: true,
    ROOM_TYPES: true,
    ROOMS: true,
    BASE_RATE_PLAN: true,
  };

  it("не показывает, пока обязательные не завершены", () => {
    expect(
      shouldShowCompletionScreen(withFlags({ HOTEL_PROFILE: true }), null),
    ).toBe(false);
  });

  it("показывает при завершённых обязательных и без ?step", () => {
    expect(shouldShowCompletionScreen(withFlags(requiredDone), null)).toBe(
      true,
    );
  });

  it("НЕ показывает, если открыт незавершённый необязательный STAFF_USERS", () => {
    expect(
      shouldShowCompletionScreen(
        withFlags({ ...requiredDone, STAFF_USERS: false }),
        "STAFF_USERS",
      ),
    ).toBe(false);
  });

  it("показывает, если STAFF_USERS уже завершён, даже при ?step=STAFF_USERS", () => {
    expect(shouldShowCompletionScreen(progress(true), "STAFF_USERS")).toBe(
      true,
    );
  });

  it("показывает при ?step на обязательный шаг (он уже done)", () => {
    expect(
      shouldShowCompletionScreen(withFlags(requiredDone), "HOTEL_PROFILE"),
    ).toBe(true);
  });
});
