/**
 * Hotel PMS — unit-тесты доступности Booking_Engine (task 8.3, Req
 * 17.8, 17.10).
 *
 * Validates: Requirements 17.8, 17.10
 */

import { describe, expect, it } from "vitest";

import type { PricingRatePlan } from "@/app/[hotelSlug]/reservations/pricing";

import {
  blockedRoomIds,
  computeRoomTypeAvailability,
  rangesOverlap,
  type AvailabilityReservation,
  type AvailabilityRoom,
} from "./availability";

const RT = "rt-1";

function room(id: string, number: string, hk = "CLEAN"): AvailabilityRoom {
  return { id, number, roomTypeId: RT, housekeepingStatus: hk };
}

function plan(from: string, to: string, price = "10000.00"): PricingRatePlan {
  return {
    id: `p-${from}`,
    roomTypeId: RT,
    validFromIso: from,
    validToIso: to,
    pricePerNight: price,
    createdAt: new Date("2026-01-01"),
    deletedAt: null,
  };
}

// =========================================================================
// rangesOverlap (Req 5.3 semantics)
// =========================================================================

describe("rangesOverlap — полуоткрытые интервалы", () => {
  it("overlapping ranges", () => {
    expect(
      rangesOverlap("2026-06-10", "2026-06-13", "2026-06-12", "2026-06-15"),
    ).toBe(true);
  });
  it("touching ranges do not overlap (checkout == checkin)", () => {
    expect(
      rangesOverlap("2026-06-10", "2026-06-12", "2026-06-12", "2026-06-14"),
    ).toBe(false);
  });
  it("disjoint ranges", () => {
    expect(
      rangesOverlap("2026-06-10", "2026-06-12", "2026-06-20", "2026-06-22"),
    ).toBe(false);
  });
  it("contained range", () => {
    expect(
      rangesOverlap("2026-06-10", "2026-06-20", "2026-06-12", "2026-06-14"),
    ).toBe(true);
  });
});

// =========================================================================
// blockedRoomIds
// =========================================================================

describe("blockedRoomIds — блокирующие статусы (Req 17.8)", () => {
  const reservations: AvailabilityReservation[] = [
    {
      roomId: "r1",
      status: "BOOKED",
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
    },
    {
      roomId: "r2",
      status: "CHECKED_OUT",
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
    },
    {
      roomId: "r3",
      status: "CANCELLED",
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
    },
    {
      roomId: "r4",
      status: "PROVISIONAL",
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
    },
    {
      roomId: "r5",
      status: "NO_SHOW",
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
    },
  ];

  it("blocks BOOKED/CHECKED_OUT/PROVISIONAL but not CANCELLED/NO_SHOW", () => {
    const blocked = blockedRoomIds(reservations, "2026-06-10", "2026-06-11");
    expect(blocked.has("r1")).toBe(true);
    expect(blocked.has("r2")).toBe(true);
    expect(blocked.has("r4")).toBe(true);
    expect(blocked.has("r3")).toBe(false);
    expect(blocked.has("r5")).toBe(false);
  });

  it("does not block non-overlapping reservations", () => {
    const blocked = blockedRoomIds(reservations, "2026-07-01", "2026-07-03");
    expect(blocked.size).toBe(0);
  });
});

// =========================================================================
// computeRoomTypeAvailability (Req 17.8, 17.10)
// =========================================================================

describe("computeRoomTypeAvailability", () => {
  const rooms = [room("r1", "101"), room("r2", "102"), room("r3", "103")];
  const ratePlans = [plan("2026-06-01", "2026-06-30")];

  it("available when enough free rooms and rate plan covers range", () => {
    const result = computeRoomTypeAvailability({
      roomTypeId: RT,
      rooms,
      reservations: [],
      ratePlans,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      roomsRequested: 2,
    });
    expect(result.available).toBe(true);
    expect(result.freeRoomCount).toBe(3);
    expect(result.totalPrice).toBe("20000.00"); // 2 ночи × 10000
    expect(result.missingRatePlan).toBe(false);
  });

  it("unavailable when missing rate plan for any Stay_Date (Req 17.10)", () => {
    const result = computeRoomTypeAvailability({
      roomTypeId: RT,
      rooms,
      reservations: [],
      ratePlans: [plan("2026-06-10", "2026-06-10")], // только одна ночь покрыта
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      roomsRequested: 1,
    });
    expect(result.available).toBe(false);
    expect(result.missingRatePlan).toBe(true);
  });

  it("excludes OUT_OF_ORDER rooms", () => {
    const result = computeRoomTypeAvailability({
      roomTypeId: RT,
      rooms: [room("r1", "101", "OUT_OF_ORDER"), room("r2", "102")],
      reservations: [],
      ratePlans,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      roomsRequested: 1,
    });
    expect(result.freeRoomCount).toBe(1);
    expect(result.freeRoomsSortedByNumber[0]!.id).toBe("r2");
  });

  it("excludes blocked rooms and reflects requested count", () => {
    const result = computeRoomTypeAvailability({
      roomTypeId: RT,
      rooms,
      reservations: [
        {
          roomId: "r1",
          status: "BOOKED",
          checkInIso: "2026-06-10",
          checkOutIso: "2026-06-12",
        },
      ],
      ratePlans,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      roomsRequested: 3,
    });
    expect(result.freeRoomCount).toBe(2);
    expect(result.available).toBe(false); // requested 3 > 2 free
  });

  it("returns free rooms sorted by number (deterministic pick, Req 17.13)", () => {
    const result = computeRoomTypeAvailability({
      roomTypeId: RT,
      rooms: [room("r3", "201"), room("r1", "101"), room("r2", "105")],
      reservations: [],
      ratePlans,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      roomsRequested: 1,
    });
    expect(result.freeRoomsSortedByNumber.map((r) => r.number)).toEqual([
      "101",
      "105",
      "201",
    ]);
  });

  it("ignores rooms of other room types", () => {
    const result = computeRoomTypeAvailability({
      roomTypeId: RT,
      rooms: [
        {
          id: "x",
          number: "101",
          roomTypeId: "other",
          housekeepingStatus: "CLEAN",
        },
      ],
      reservations: [],
      ratePlans,
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
      roomsRequested: 1,
    });
    expect(result.freeRoomCount).toBe(0);
    expect(result.available).toBe(false);
  });
});
