/**
 * Hotel PMS — unit-тесты чистой модели Booking_Grid (task 4.6, Req
 * 4.1–4.4, 4.11).
 *
 * Покрываем: нормализацию длины окна (7/14/30), построение колонок,
 * раскладку Reservation в блоки с clamp по краям окна и полуоткрытой
 * семантикой `[checkIn, checkOut)`.
 *
 * Validates: Requirements 4.1, 4.2, 4.3, 4.4
 */

import { describe, expect, it } from "vitest";

import {
  buildColumns,
  buildGridRows,
  GRID_DEFAULT_SPAN,
  layoutReservation,
  normalizeGridSpan,
  shiftIsoRange,
  utcMsToIso,
  isoToUtcMs,
  type GridReservationInput,
} from "./grid-model";

// =========================================================================
// normalizeGridSpan (Req 4.4)
// =========================================================================

describe("normalizeGridSpan — допустимые 7/14/30 (Req 4.4)", () => {
  it.each<[input: unknown, expected: number]>([
    [7, 7],
    [14, 14],
    [30, 30],
    ["7", 7],
    ["30", 30],
    [10, GRID_DEFAULT_SPAN],
    [0, GRID_DEFAULT_SPAN],
    [-7, GRID_DEFAULT_SPAN],
    ["abc", GRID_DEFAULT_SPAN],
    [undefined, GRID_DEFAULT_SPAN],
    [null, GRID_DEFAULT_SPAN],
  ])("input=%s → %s", (input, expected) => {
    expect(normalizeGridSpan(input)).toBe(expected);
  });

  it("default span is 14 (Req 4.3)", () => {
    expect(GRID_DEFAULT_SPAN).toBe(14);
  });
});

// =========================================================================
// buildColumns (Req 4.1, 4.3)
// =========================================================================

describe("buildColumns", () => {
  it("builds N consecutive Stay_Date columns from start", () => {
    const cols = buildColumns("2026-06-10", 7);
    expect(cols).toEqual([
      "2026-06-10",
      "2026-06-11",
      "2026-06-12",
      "2026-06-13",
      "2026-06-14",
      "2026-06-15",
      "2026-06-16",
    ]);
  });

  it("crosses month boundary correctly", () => {
    const cols = buildColumns("2026-06-29", 7);
    expect(cols[0]).toBe("2026-06-29");
    expect(cols[2]).toBe("2026-07-01");
    expect(cols).toHaveLength(7);
  });

  it("isoToUtcMs/utcMsToIso round-trip", () => {
    expect(utcMsToIso(isoToUtcMs("2026-02-28"))).toBe("2026-02-28");
  });
});

// =========================================================================
// shiftIsoRange (task 4.8 — drag-and-drop)
// =========================================================================

describe("shiftIsoRange — сдвиг диапазона сохраняет длительность (Req 4.7)", () => {
  it.each<[delta: number, inIso: string, outIso: string]>([
    [1, "2026-06-11", "2026-06-13"],
    [-1, "2026-06-09", "2026-06-11"],
    [7, "2026-06-17", "2026-06-19"],
    [0, "2026-06-10", "2026-06-12"],
    [-10, "2026-05-31", "2026-06-02"],
  ])("delta=%i → %s..%s", (delta, inIso, outIso) => {
    const shifted = shiftIsoRange("2026-06-10", "2026-06-12", delta);
    expect(shifted.checkInIso).toBe(inIso);
    expect(shifted.checkOutIso).toBe(outIso);
  });

  it("preserves the number of nights regardless of delta", () => {
    const base = { ci: "2026-06-10", co: "2026-06-15" }; // 5 ночей
    for (const delta of [-30, -1, 0, 3, 30]) {
      const s = shiftIsoRange(base.ci, base.co, delta);
      const nights =
        (isoToUtcMs(s.checkOutIso) - isoToUtcMs(s.checkInIso)) / 86_400_000;
      expect(nights).toBe(5);
    }
  });

  it("crosses month boundary correctly", () => {
    const s = shiftIsoRange("2026-06-29", "2026-06-30", 2);
    expect(s.checkInIso).toBe("2026-07-01");
    expect(s.checkOutIso).toBe("2026-07-02");
  });
});

// =========================================================================
// layoutReservation (Req 4.2)
// =========================================================================

const START = "2026-06-10";
const SPAN = 14; // окно 2026-06-10 .. 2026-06-23

function res(
  checkIn: string,
  checkOut: string,
  status = "BOOKED",
): GridReservationInput {
  return {
    id: `${checkIn}_${checkOut}`,
    roomId: "room-1",
    checkInIso: checkIn,
    checkOutIso: checkOut,
    status,
  };
}

describe("layoutReservation — полуоткрытость [checkIn, checkOut) (Req 4.2)", () => {
  it("occupies checkIn..checkOut-1 (2 nights → 2 cells)", () => {
    const block = layoutReservation(
      res("2026-06-10", "2026-06-12"),
      START,
      SPAN,
    );
    expect(block).not.toBeNull();
    expect(block!.startIndex).toBe(0);
    expect(block!.span).toBe(2); // колонки 10 и 11, не 12
    expect(block!.clippedStart).toBe(false);
    expect(block!.clippedEnd).toBe(false);
  });

  it("one-night stay occupies exactly 1 cell", () => {
    const block = layoutReservation(
      res("2026-06-15", "2026-06-16"),
      START,
      SPAN,
    );
    expect(block!.startIndex).toBe(5);
    expect(block!.span).toBe(1);
  });

  it("clamps a reservation starting before the window", () => {
    const block = layoutReservation(
      res("2026-06-05", "2026-06-13"),
      START,
      SPAN,
    );
    expect(block!.startIndex).toBe(0);
    expect(block!.span).toBe(3); // 10,11,12 visible (checkOut 13 exclusive)
    expect(block!.clippedStart).toBe(true);
    expect(block!.clippedEnd).toBe(false);
  });

  it("clamps a reservation ending after the window", () => {
    // окно последний день index 13 = 2026-06-23
    const block = layoutReservation(
      res("2026-06-22", "2026-06-30"),
      START,
      SPAN,
    );
    expect(block!.startIndex).toBe(12); // 2026-06-22
    expect(block!.span).toBe(2); // 22, 23
    expect(block!.clippedEnd).toBe(true);
  });

  it("returns null when entirely before the window", () => {
    expect(
      layoutReservation(res("2026-06-01", "2026-06-10"), START, SPAN),
    ).toBeNull();
  });

  it("returns null when entirely after the window", () => {
    expect(
      layoutReservation(res("2026-06-24", "2026-06-28"), START, SPAN),
    ).toBeNull();
  });

  it("checkOut exactly at window start → null (no occupied date in window)", () => {
    // checkOut 2026-06-10 exclusive → last occupied 06-09, before window.
    expect(
      layoutReservation(res("2026-06-08", "2026-06-10"), START, SPAN),
    ).toBeNull();
  });
});

// =========================================================================
// buildGridRows
// =========================================================================

describe("buildGridRows", () => {
  it("groups blocks by room and keeps empty rooms", () => {
    const rooms = ["room-1", "room-2", "room-3"];
    const reservations = [
      { ...res("2026-06-10", "2026-06-12"), roomId: "room-1" },
      { ...res("2026-06-14", "2026-06-15"), roomId: "room-1" },
      { ...res("2026-06-11", "2026-06-13"), roomId: "room-2" },
    ];
    const rows = buildGridRows(rooms, reservations, START, SPAN);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.blocks).toHaveLength(2);
    expect(rows[1]!.blocks).toHaveLength(1);
    expect(rows[2]!.blocks).toHaveLength(0);
  });

  it("sorts blocks within a row by startIndex", () => {
    const reservations = [
      { ...res("2026-06-18", "2026-06-19"), roomId: "room-1", id: "late" },
      { ...res("2026-06-10", "2026-06-11"), roomId: "room-1", id: "early" },
    ];
    const rows = buildGridRows(["room-1"], reservations, START, SPAN);
    expect(rows[0]!.blocks.map((b) => b.id)).toEqual(["early", "late"]);
  });

  it("ignores reservations for rooms not in the list", () => {
    const reservations = [
      { ...res("2026-06-10", "2026-06-12"), roomId: "ghost" },
    ];
    const rows = buildGridRows(["room-1"], reservations, START, SPAN);
    expect(rows[0]!.blocks).toHaveLength(0);
  });

  it("drops reservations outside the window", () => {
    const reservations = [
      { ...res("2026-01-01", "2026-01-05"), roomId: "room-1" },
    ];
    const rows = buildGridRows(["room-1"], reservations, START, SPAN);
    expect(rows[0]!.blocks).toHaveLength(0);
  });
});
