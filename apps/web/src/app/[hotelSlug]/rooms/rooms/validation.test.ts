/**
 * Hotel PMS — unit-тесты валидации Room Server Actions (task 3.2).
 *
 * Покрываем чистую валидацию `createRoomSchema` и `updateRoomSchema`
 * (Req 3.6, 3.7, 3.9), плюс резерв локализации (Req 12.13). Сами
 * Server-Action слои с Prisma-запросами на уникальность номера,
 * проверку active Room_Type того же тенанта и блокировку delete по
 * активным Reservation тестируются интеграционно (фаза 18); здесь —
 * только то, что выполняется без БД.
 *
 * Validates: Requirements 3.5, 3.6, 3.7, 3.8, 3.9, 3.11, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  createRoomSchema,
  fieldErrorsFromZod,
  localizeRoomError,
  rawRoomFromFormData,
  ROOM_FALLBACK_LOCALE,
  ROOM_FLOOR_MAX,
  ROOM_FLOOR_MIN,
  ROOM_INITIAL_HOUSEKEEPING_STATUS,
  ROOM_NUMBER_MAX,
  ROOM_NUMBER_MIN,
  roomFloorSchema,
  roomNumberSchema,
  roomTypeIdSchema,
  shapeRoomInput,
  updateRoomSchema,
  type RoomErrorKey,
} from "./validation";

const VALID_ROOM_TYPE_ID = "11111111-2222-4333-8444-555555555555";

const VALID_INPUT = {
  number: "101",
  roomTypeId: VALID_ROOM_TYPE_ID,
  floor: 1,
};

describe("createRoomSchema — happy path (Req 3.6)", () => {
  it("accepts a fully valid payload", () => {
    const result = createRoomSchema.safeParse(VALID_INPUT);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.number).toBe("101");
      expect(result.data.roomTypeId).toBe(VALID_ROOM_TYPE_ID);
      expect(result.data.floor).toBe(1);
    }
  });

  it("trims surrounding whitespace from number", () => {
    const result = createRoomSchema.safeParse({
      ...VALID_INPUT,
      number: "  B-204  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.number).toBe("B-204");
    }
  });

  it("accepts negative basement floors and the upper bound", () => {
    expect(
      createRoomSchema.safeParse({ ...VALID_INPUT, floor: ROOM_FLOOR_MIN })
        .success,
    ).toBe(true);
    expect(
      createRoomSchema.safeParse({ ...VALID_INPUT, floor: ROOM_FLOOR_MAX })
        .success,
    ).toBe(true);
    expect(
      createRoomSchema.safeParse({ ...VALID_INPUT, floor: 0 }).success,
    ).toBe(true);
  });
});

describe("roomNumberSchema — Req 3.6 (length 1..10, printable ASCII)", () => {
  it.each<[label: string, number: string]>([
    [`max length ${ROOM_NUMBER_MAX}`, "A".repeat(ROOM_NUMBER_MAX)],
    [`min length ${ROOM_NUMBER_MIN}`, "1"],
    ["digits only", "203"],
    ["letter prefix", "B-204"],
    ["digits and letters", "12A"],
    ["with internal space", "Suite 1"],
    ["punctuation", "#7"],
  ])("accepts a valid number: %s", (_label, value) => {
    expect(roomNumberSchema.safeParse(value).success).toBe(true);
  });

  it.each<[label: string, number: string]>([
    ["empty", ""],
    ["only whitespace", "   "],
    [
      `longer than ${ROOM_NUMBER_MAX} after trim`,
      "A".repeat(ROOM_NUMBER_MAX + 1),
    ],
    ["cyrillic", "Стандарт"],
    ["emoji", "12🚪"],
    // Internal control chars (tab, newline) — trim only strips edges,
    // so an interior control char must still be rejected by the regex.
    ["internal tab", "10\t1"],
    ["internal newline", "10\n1"],
  ])("rejects an invalid number: %s", (_label, value) => {
    expect(roomNumberSchema.safeParse(value).success).toBe(false);
  });
});

describe("roomFloorSchema — Req 3.6 (-5..200 integer)", () => {
  it.each([
    ROOM_FLOOR_MIN,
    ROOM_FLOOR_MAX,
    0,
    -1,
    1,
    Math.floor((ROOM_FLOOR_MIN + ROOM_FLOOR_MAX) / 2),
  ])("accepts a valid floor: %s", (floor) => {
    expect(roomFloorSchema.safeParse(floor).success).toBe(true);
  });

  it.each([
    ROOM_FLOOR_MIN - 1,
    ROOM_FLOOR_MAX + 1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ])("rejects an out-of-range or non-integer floor: %s", (floor) => {
    expect(roomFloorSchema.safeParse(floor).success).toBe(false);
  });
});

describe("roomTypeIdSchema — Req 3.6 (UUID)", () => {
  it("accepts a canonical UUID", () => {
    expect(roomTypeIdSchema.safeParse(VALID_ROOM_TYPE_ID).success).toBe(true);
  });

  it.each([
    "",
    "not-a-uuid",
    "11111111-2222-4333-8444",
    "11111111222243338444555555555555",
    " 11111111-2222-4333-8444-555555555555",
  ])("rejects malformed roomTypeId: %s", (value) => {
    expect(roomTypeIdSchema.safeParse(value).success).toBe(false);
  });
});

describe("createRoomSchema — error path (Req 3.9)", () => {
  it("rejects missing number with numberInvalid", () => {
    const result = createRoomSchema.safeParse({
      ...VALID_INPUT,
      number: "",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.number).toBe("errors.room.numberInvalid");
    }
  });

  it("rejects out-of-range floor with floorInvalid", () => {
    const result = createRoomSchema.safeParse({
      ...VALID_INPUT,
      floor: ROOM_FLOOR_MAX + 1,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.floor).toBe("errors.room.floorInvalid");
    }
  });

  it("rejects malformed roomTypeId with roomTypeInvalid", () => {
    const result = createRoomSchema.safeParse({
      ...VALID_INPUT,
      roomTypeId: "not-a-uuid",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.roomTypeId).toBe("errors.room.roomTypeInvalid");
    }
  });

  it("collapses to one error per offending field", () => {
    const result = createRoomSchema.safeParse({
      number: "",
      roomTypeId: "bad",
      floor: 9999,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors).toEqual({
        number: "errors.room.numberInvalid",
        roomTypeId: "errors.room.roomTypeInvalid",
        floor: "errors.room.floorInvalid",
      });
    }
  });
});

describe("updateRoomSchema — id is required (Req 3.5)", () => {
  it("requires a UUID id", () => {
    const result = updateRoomSchema.safeParse({
      ...VALID_INPUT,
      id: "not-a-uuid",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a UUID id and the same shape as create", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateRoomSchema.safeParse({ ...VALID_INPUT, id });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.id).toBe(id);
    }
  });

  it("does not accept housekeepingStatus from form input (Req 3.8)", () => {
    // Schema is not `.strict()`, so unknown fields are silently dropped
    // rather than rejected — but they MUST NOT round-trip into parsed
    // output. This guards Req 3.8: the server controls housekeeping
    // status, never the form.
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateRoomSchema.safeParse({
      ...VALID_INPUT,
      id,
      housekeepingStatus: "OUT_OF_ORDER",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty("housekeepingStatus");
    }
  });
});

describe("ROOM_INITIAL_HOUSEKEEPING_STATUS — Req 3.8", () => {
  it("is fixed to CLEAN as a compile-time constant", () => {
    expect(ROOM_INITIAL_HOUSEKEEPING_STATUS).toBe("CLEAN");
  });
});

describe("localizeRoomError — fallback to ru (Req 12.13)", () => {
  it("returns ru by default", () => {
    const ru = localizeRoomError("errors.room.numberInvalid");
    expect(ru).toBe(
      localizeRoomError("errors.room.numberInvalid", ROOM_FALLBACK_LOCALE),
    );
  });

  it("supports kk and en for referencedByReservation (Req 3.11)", () => {
    expect(
      localizeRoomError("errors.room.referencedByReservation", "en"),
    ).toMatch(/active reservation/i);
    expect(
      localizeRoomError("errors.room.referencedByReservation", "kk"),
    ).toMatch(/брондау/u);
  });

  it("falls back to ru for an unknown key", () => {
    const unknownKey = "errors.room.totallyNotAKey" as RoomErrorKey;
    expect(localizeRoomError(unknownKey, "en")).toBe(
      localizeRoomError("errors.room.unknown", "ru"),
    );
  });
});

describe("shapeRoomInput / rawRoomFromFormData", () => {
  it("converts FormData fields into the schema-expected shape", () => {
    const form = new FormData();
    form.set("number", "203");
    form.set("roomTypeId", VALID_ROOM_TYPE_ID);
    form.set("floor", "2");

    const raw = rawRoomFromFormData(form);
    const shaped = shapeRoomInput(raw);
    expect(shaped.number).toBe("203");
    expect(shaped.roomTypeId).toBe(VALID_ROOM_TYPE_ID);
    expect(shaped.floor).toBe(2);

    const result = createRoomSchema.safeParse(shaped);
    expect(result.success).toBe(true);
  });

  it("converts an empty floor to NaN so schema reports floorInvalid", () => {
    const form = new FormData();
    form.set("floor", "");
    const raw = rawRoomFromFormData(form);
    const shaped = shapeRoomInput(raw);
    expect(Number.isNaN(shaped.floor)).toBe(true);
  });

  it("converts a non-numeric floor to NaN", () => {
    const form = new FormData();
    form.set("floor", "third");
    const raw = rawRoomFromFormData(form);
    const shaped = shapeRoomInput(raw);
    expect(Number.isNaN(shaped.floor)).toBe(true);
  });

  it("preserves negative floors as numbers", () => {
    const form = new FormData();
    form.set("floor", "-2");
    const raw = rawRoomFromFormData(form);
    const shaped = shapeRoomInput(raw);
    expect(shaped.floor).toBe(-2);
  });
});
