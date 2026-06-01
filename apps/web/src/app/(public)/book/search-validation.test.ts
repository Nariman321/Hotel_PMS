/**
 * Hotel PMS — unit-тесты валидации поиска Booking_Engine (task 8.2, Req
 * 17.6, 17.7, 12.13).
 *
 * Validates: Requirements 17.6, 17.7, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  bookingSearchSchema,
  BE_GUESTS_MAX,
  BE_GUESTS_MIN,
  BE_ROOMS_MAX,
  BE_ROOMS_MIN,
  firstSearchErrorKey,
  localizeBookingError,
  type BookingSearchErrorKey,
} from "./search-validation";

const valid = {
  checkInDate: "2026-06-10",
  checkOutDate: "2026-06-12",
  guests: 2,
  rooms: 1,
};

describe("bookingSearchSchema — Req 17.6, 17.7", () => {
  it("accepts a valid search", () => {
    expect(bookingSearchSchema.safeParse(valid).success).toBe(true);
  });

  it.each([BE_GUESTS_MIN, BE_GUESTS_MAX])(
    "accepts guests boundary %i",
    (guests) => {
      expect(bookingSearchSchema.safeParse({ ...valid, guests }).success).toBe(
        true,
      );
    },
  );

  it.each([0, 11, -1, 2.5])("rejects guests %s", (guests) => {
    const r = bookingSearchSchema.safeParse({ ...valid, guests });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(firstSearchErrorKey(r.error)).toBe("errors.booking.guestsInvalid");
    }
  });

  it.each([BE_ROOMS_MIN, BE_ROOMS_MAX])(
    "accepts rooms boundary %i",
    (rooms) => {
      expect(bookingSearchSchema.safeParse({ ...valid, rooms }).success).toBe(
        true,
      );
    },
  );

  it.each([0, 6, -1])("rejects rooms %s", (rooms) => {
    const r = bookingSearchSchema.safeParse({ ...valid, rooms });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(firstSearchErrorKey(r.error)).toBe("errors.booking.roomsInvalid");
    }
  });

  it("rejects checkOut <= checkIn (Req 17.7)", () => {
    const r = bookingSearchSchema.safeParse({
      ...valid,
      checkOutDate: "2026-06-10",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(firstSearchErrorKey(r.error)).toBe(
        "errors.booking.dateRangeInvalid",
      );
    }
  });

  it.each(["2026-13-01", "2026-02-30", "bad", ""])(
    "rejects invalid date %s",
    (d) => {
      const r = bookingSearchSchema.safeParse({ ...valid, checkInDate: d });
      expect(r.success).toBe(false);
      if (!r.success) {
        expect(firstSearchErrorKey(r.error)).toBe("errors.booking.dateInvalid");
      }
    },
  );
});

describe("localizeBookingError — fallback на ru (Req 12.13)", () => {
  const KEYS: BookingSearchErrorKey[] = [
    "errors.booking.dateInvalid",
    "errors.booking.dateRangeInvalid",
    "errors.booking.guestsInvalid",
    "errors.booking.roomsInvalid",
    "errors.booking.rateLimited",
    "errors.booking.unknown",
  ];

  it("has ru/kk/en for every key", () => {
    for (const key of KEYS) {
      expect(localizeBookingError(key, "ru").length).toBeGreaterThan(0);
      expect(localizeBookingError(key, "kk").length).toBeGreaterThan(0);
      expect(localizeBookingError(key, "en").length).toBeGreaterThan(0);
    }
  });

  it("falls back to ru for unknown locale", () => {
    const ru = localizeBookingError("errors.booking.guestsInvalid", "ru");
    // @ts-expect-error — намеренно невалидный locale.
    expect(localizeBookingError("errors.booking.guestsInvalid", "fr")).toBe(ru);
  });
});
