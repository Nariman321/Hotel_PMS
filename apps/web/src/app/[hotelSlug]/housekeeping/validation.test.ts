/**
 * Hotel PMS — unit-тесты правил перехода Housekeeping_Status (tasks
 * 7.2–7.5, Req 10.2, 10.3, 10.4, 10.5, 12.13).
 *
 * Validates: Requirements 10.2, 10.3, 10.4, 10.5, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  changeHousekeepingSchema,
  evaluateHousekeepingTransition,
  HOUSEKEEPER_ALLOWED_STATUSES,
  localizeHousekeepingError,
  type HousekeepingErrorKey,
  type HousekeepingStatus,
} from "./validation";

const ROOM_ID = "11111111-1111-4111-8111-111111111111";

// =========================================================================
// schema (Req 10.5)
// =========================================================================

describe("changeHousekeepingSchema — enum + uuid (Req 10.5)", () => {
  it.each(["CLEAN", "DIRTY", "INSPECTED", "OUT_OF_ORDER"])(
    "accepts %s",
    (status) => {
      expect(
        changeHousekeepingSchema.safeParse({ roomId: ROOM_ID, status }).success,
      ).toBe(true);
    },
  );

  it.each(["clean", "BROKEN", "", "123"])(
    "rejects invalid status %s",
    (status) => {
      expect(
        changeHousekeepingSchema.safeParse({ roomId: ROOM_ID, status }).success,
      ).toBe(false);
    },
  );

  it("rejects a non-UUID roomId", () => {
    expect(
      changeHousekeepingSchema.safeParse({ roomId: "x", status: "CLEAN" })
        .success,
    ).toBe(false);
  });
});

// =========================================================================
// evaluateHousekeepingTransition (Req 10.2, 10.3, 10.4)
// =========================================================================

describe("evaluateHousekeepingTransition — HOUSEKEEPER (Req 10.2, 10.3)", () => {
  it.each<[HousekeepingStatus, HousekeepingStatus]>([
    ["DIRTY", "CLEAN"],
    ["CLEAN", "INSPECTED"],
    ["INSPECTED", "DIRTY"],
  ])("allows %s → %s", (from, to) => {
    expect(evaluateHousekeepingTransition("HOUSEKEEPER", from, to)).toBeNull();
  });

  it("forbids HOUSEKEEPER setting OUT_OF_ORDER (Req 10.3)", () => {
    expect(
      evaluateHousekeepingTransition("HOUSEKEEPER", "DIRTY", "OUT_OF_ORDER"),
    ).toBe("errors.housekeeping.outOfOrderForbidden");
  });

  it("forbids HOUSEKEEPER changing a room that is OUT_OF_ORDER (Req 10.3)", () => {
    expect(
      evaluateHousekeepingTransition("HOUSEKEEPER", "OUT_OF_ORDER", "CLEAN"),
    ).toBe("errors.housekeeping.roomLocked");
  });
});

describe("evaluateHousekeepingTransition — HOTEL_OWNER (Req 10.4)", () => {
  it.each<[HousekeepingStatus, HousekeepingStatus]>([
    ["DIRTY", "OUT_OF_ORDER"],
    ["OUT_OF_ORDER", "CLEAN"],
    ["CLEAN", "INSPECTED"],
  ])("allows owner %s → %s", (from, to) => {
    expect(evaluateHousekeepingTransition("HOTEL_OWNER", from, to)).toBeNull();
  });
});

describe("evaluateHousekeepingTransition — other roles", () => {
  it.each(["RECEPTIONIST", "SUPER_ADMIN"] as const)("forbids %s", (role) => {
    expect(evaluateHousekeepingTransition(role, "DIRTY", "CLEAN")).toBe(
      "errors.housekeeping.forbidden",
    );
  });
});

describe("HOUSEKEEPER_ALLOWED_STATUSES", () => {
  it("excludes OUT_OF_ORDER", () => {
    expect(HOUSEKEEPER_ALLOWED_STATUSES).not.toContain("OUT_OF_ORDER");
    expect(HOUSEKEEPER_ALLOWED_STATUSES).toEqual([
      "CLEAN",
      "DIRTY",
      "INSPECTED",
    ]);
  });
});

// =========================================================================
// localizeHousekeepingError — i18n fallback (Req 12.13)
// =========================================================================

describe("localizeHousekeepingError — fallback на ru (Req 12.13)", () => {
  const KEYS: HousekeepingErrorKey[] = [
    "errors.housekeeping.statusInvalid",
    "errors.housekeeping.outOfOrderForbidden",
    "errors.housekeeping.roomLocked",
    "errors.housekeeping.roomNotFound",
    "errors.housekeeping.forbidden",
    "errors.housekeeping.unknown",
  ];

  it("has ru/kk/en for every key", () => {
    for (const key of KEYS) {
      expect(localizeHousekeepingError(key, "ru").length).toBeGreaterThan(0);
      expect(localizeHousekeepingError(key, "kk").length).toBeGreaterThan(0);
      expect(localizeHousekeepingError(key, "en").length).toBeGreaterThan(0);
    }
  });

  it("falls back to ru for an unknown locale", () => {
    const ru = localizeHousekeepingError(
      "errors.housekeeping.roomLocked",
      "ru",
    );
    expect(
      // @ts-expect-error — намеренно невалидный locale.
      localizeHousekeepingError("errors.housekeeping.roomLocked", "fr"),
    ).toBe(ru);
  });
});
