/**
 * Hotel PMS — unit-тесты валидации createReservation (task 4.1).
 *
 * Покрываем чистую валидацию `createReservationSchema` (Req 5.1, 5.3,
 * 5.5, 5.6 диапазон, 5.7), Stay_Date helpers и резерв локализации
 * (Req 12.13). Capacity-проверка (≤ baseCapacity) и пересечения (5.4)
 * — в Server Action с БД (интеграционно, фаза 18).
 *
 * Validates: Requirements 5.1, 5.3, 5.5, 5.6, 5.7, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  createReservationSchema,
  fieldErrorsFromZod,
  isoDateToUtcDate,
  localizeReservationError,
  nightsBetween,
  RESERVATION_FALLBACK_LOCALE,
  RESERVATION_GUESTS_MAX,
  RESERVATION_GUESTS_MIN,
  RESERVATION_NOTES_MAX,
  shapeReservationInput,
  updateReservationNotesSchema,
  updateReservationSchema,
  type ReservationErrorKey,
} from "./validation";

const ROOM_ID = "11111111-1111-4111-8111-111111111111";
const GUEST_ID = "22222222-2222-4222-8222-222222222222";

const VALID = {
  roomId: ROOM_ID,
  guestId: GUEST_ID,
  checkInDate: "2026-06-10",
  checkOutDate: "2026-06-12",
  guestsCount: 2,
  notes: "Поздний заезд",
};

// =========================================================================
// happy path
// =========================================================================

describe("createReservationSchema — happy path (Req 5.1)", () => {
  it("accepts a fully valid reservation", () => {
    expect(createReservationSchema.safeParse(VALID).success).toBe(true);
  });

  it("accepts without notes", () => {
    const { notes: _notes, ...rest } = VALID;
    expect(createReservationSchema.safeParse(rest).success).toBe(true);
  });

  it("normalizes empty notes to undefined", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      notes: "   ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.notes).toBeUndefined();
    }
  });
});

// =========================================================================
// dates (Req 5.3, 5.5)
// =========================================================================

describe("date order — checkOut > checkIn (Req 5.5)", () => {
  it("rejects equal dates (zero nights)", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      checkInDate: "2026-06-10",
      checkOutDate: "2026-06-10",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).checkOutDate).toBe(
        "errors.reservation.dateRangeInvalid",
      );
    }
  });

  it("rejects checkOut before checkIn", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      checkInDate: "2026-06-12",
      checkOutDate: "2026-06-10",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).checkOutDate).toBe(
        "errors.reservation.dateRangeInvalid",
      );
    }
  });

  it("accepts one-night stay", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      checkInDate: "2026-06-10",
      checkOutDate: "2026-06-11",
    });
    expect(result.success).toBe(true);
  });

  it.each([
    ["malformed", "2026/06/10"],
    ["non-existent calendar date", "2026-02-30"],
    ["empty", ""],
    ["month 13", "2026-13-01"],
  ])("rejects invalid checkInDate: %s", (_label, value) => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      checkInDate: value,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).checkInDate).toBe(
        "errors.reservation.dateInvalid",
      );
    }
  });
});

describe("nightsBetween — Stay_Date semantics (Req 5.3)", () => {
  it.each<[inIso: string, outIso: string, nights: number]>([
    ["2026-06-10", "2026-06-12", 2], // 10, 11 → 2 ночи
    ["2026-06-10", "2026-06-11", 1],
    ["2026-06-10", "2026-06-10", 0],
    ["2026-06-01", "2026-07-01", 30],
    ["2026-02-28", "2026-03-01", 1], // 2026 не високосный
  ])("%s → %s = %i nights", (inIso, outIso, nights) => {
    expect(nightsBetween(inIso, outIso)).toBe(nights);
  });
});

describe("isoDateToUtcDate — UTC midnight", () => {
  it("converts ISO date to UTC midnight Date", () => {
    const d = isoDateToUtcDate("2026-06-10");
    expect(d.toISOString()).toBe("2026-06-10T00:00:00.000Z");
  });
});

// =========================================================================
// guestsCount (Req 5.6 range)
// =========================================================================

describe("guestsCount — 1..10 (Req 5.6)", () => {
  it.each<[value: number, ok: boolean]>([
    [RESERVATION_GUESTS_MIN, true],
    [RESERVATION_GUESTS_MAX, true],
    [0, false],
    [-1, false],
    [11, false],
    [2.5, false],
  ])("count=%s → ok=%s", (value, ok) => {
    expect(
      createReservationSchema.safeParse({ ...VALID, guestsCount: value })
        .success,
    ).toBe(ok);
  });

  it("maps invalid count to guestsCountInvalid", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      guestsCount: 0,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).guestsCount).toBe(
        "errors.reservation.guestsCountInvalid",
      );
    }
  });
});

// =========================================================================
// notes (Req 5.7)
// =========================================================================

describe("notes — ≤1000 (Req 5.7)", () => {
  it("accepts notes at the max length boundary", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      notes: "x".repeat(RESERVATION_NOTES_MAX),
    });
    expect(result.success).toBe(true);
  });

  it("rejects notes longer than max", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      notes: "x".repeat(RESERVATION_NOTES_MAX + 1),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).notes).toBe(
        "errors.reservation.notesTooLong",
      );
    }
  });
});

// =========================================================================
// roomId / guestId
// =========================================================================

describe("roomId / guestId — UUID", () => {
  it.each(["", "not-a-uuid", "123"])("rejects invalid roomId %s", (roomId) => {
    const result = createReservationSchema.safeParse({ ...VALID, roomId });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).roomId).toBe(
        "errors.reservation.roomInvalid",
      );
    }
  });

  it("rejects invalid guestId", () => {
    const result = createReservationSchema.safeParse({
      ...VALID,
      guestId: "x",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).guestId).toBe(
        "errors.reservation.guestInvalid",
      );
    }
  });
});

// =========================================================================
// shapeReservationInput
// =========================================================================

describe("shapeReservationInput — coercion", () => {
  it("coerces guestsCount string to number", () => {
    const shaped = shapeReservationInput({ ...VALID, guestsCount: "3" });
    expect(shaped.guestsCount).toBe(3);
  });

  it("maps empty guestsCount string to NaN", () => {
    const shaped = shapeReservationInput({ ...VALID, guestsCount: "" });
    expect(Number.isNaN(shaped.guestsCount as number)).toBe(true);
  });

  it("full pipeline shape → schema accepts", () => {
    const shaped = shapeReservationInput({ ...VALID, guestsCount: "2" });
    expect(createReservationSchema.safeParse(shaped).success).toBe(true);
  });
});

// =========================================================================
// updateReservationSchema (task 4.3)
// =========================================================================

describe("updateReservationSchema — requires UUID id + same rules", () => {
  const VALID_UPDATE = {
    ...VALID,
    id: "33333333-3333-4333-8333-333333333333",
  };

  it("accepts a valid update payload", () => {
    expect(updateReservationSchema.safeParse(VALID_UPDATE).success).toBe(true);
  });

  it.each(["", "not-a-uuid", "123"])("rejects invalid id %s", (id) => {
    expect(
      updateReservationSchema.safeParse({ ...VALID_UPDATE, id }).success,
    ).toBe(false);
  });

  it("applies the same date-order rule (Req 5.8)", () => {
    const result = updateReservationSchema.safeParse({
      ...VALID_UPDATE,
      checkInDate: "2026-06-12",
      checkOutDate: "2026-06-10",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).checkOutDate).toBe(
        "errors.reservation.dateRangeInvalid",
      );
    }
  });
});

describe("updateReservationNotesSchema — id + notes only (Req 5.11)", () => {
  const ID = "33333333-3333-4333-8333-333333333333";

  it("accepts id + notes", () => {
    expect(
      updateReservationNotesSchema.safeParse({ id: ID, notes: "Поздний выезд" })
        .success,
    ).toBe(true);
  });

  it("accepts empty notes (normalized to undefined)", () => {
    const result = updateReservationNotesSchema.safeParse({
      id: ID,
      notes: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.notes).toBeUndefined();
    }
  });

  it("rejects notes longer than max", () => {
    const result = updateReservationNotesSchema.safeParse({
      id: ID,
      notes: "x".repeat(RESERVATION_NOTES_MAX + 1),
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid id", () => {
    expect(
      updateReservationNotesSchema.safeParse({ id: "x", notes: "ok" }).success,
    ).toBe(false);
  });
});

// =========================================================================
// localizeReservationError — i18n fallback (Req 12.13)
// =========================================================================

describe("localizeReservationError — fallback на ru (Req 12.13)", () => {
  const KEYS: ReservationErrorKey[] = [
    "errors.reservation.roomInvalid",
    "errors.reservation.roomNotFound",
    "errors.reservation.guestInvalid",
    "errors.reservation.guestNotFound",
    "errors.reservation.dateInvalid",
    "errors.reservation.dateRangeInvalid",
    "errors.reservation.guestsCountInvalid",
    "errors.reservation.guestsExceedCapacity",
    "errors.reservation.notesTooLong",
    "errors.reservation.overlap",
    "errors.reservation.editLocked",
    "errors.reservation.notFound",
    "errors.reservation.unknown",
  ];

  it("has ru/kk/en for every key", () => {
    for (const key of KEYS) {
      expect(localizeReservationError(key, "ru").length).toBeGreaterThan(0);
      expect(localizeReservationError(key, "kk").length).toBeGreaterThan(0);
      expect(localizeReservationError(key, "en").length).toBeGreaterThan(0);
    }
  });

  it("defaults to ru when locale omitted", () => {
    expect(localizeReservationError("errors.reservation.overlap")).toBe(
      localizeReservationError("errors.reservation.overlap", "ru"),
    );
  });

  it("falls back to ru for an unknown locale", () => {
    const ru = localizeReservationError("errors.reservation.overlap", "ru");
    // @ts-expect-error — намеренно невалидный locale.
    expect(localizeReservationError("errors.reservation.overlap", "fr")).toBe(
      ru,
    );
  });

  it("falls back to unknown(ru) for an unknown key", () => {
    const fallback = localizeReservationError(
      "errors.reservation.unknown",
      "ru",
    );
    // @ts-expect-error — намеренно невалидный ключ.
    expect(localizeReservationError("errors.reservation.nope", "en")).toBe(
      fallback,
    );
  });

  it("exposes ru as the fallback locale", () => {
    expect(RESERVATION_FALLBACK_LOCALE).toBe("ru");
  });

  it("ru/kk/en differ for overlap (real translations)", () => {
    const ru = localizeReservationError("errors.reservation.overlap", "ru");
    const kk = localizeReservationError("errors.reservation.overlap", "kk");
    const en = localizeReservationError("errors.reservation.overlap", "en");
    expect(new Set([ru, kk, en]).size).toBe(3);
  });
});
