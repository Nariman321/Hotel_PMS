/**
 * Hotel PMS — unit-тесты сигнатуры состояния Booking_Grid (task 4.9,
 * Req 4.10, 10.7).
 *
 * Проверяем: детерминизм (одинаковый вход → одинаковая сигнатура),
 * независимость от порядка строк, и чувствительность к значимым
 * изменениям (статус брони, даты, housekeeping-статус).
 *
 * Validates: Requirements 4.10, 10.7
 */

import { describe, expect, it } from "vitest";

import {
  canonicalGridState,
  computeGridSignature,
  type GridSignatureInput,
} from "./grid-signature";

const BASE: GridSignatureInput = {
  startIso: "2026-06-10",
  span: 14,
  reservations: [
    {
      id: "r1",
      roomId: "room-1",
      status: "BOOKED",
      checkInIso: "2026-06-10",
      checkOutIso: "2026-06-12",
    },
    {
      id: "r2",
      roomId: "room-2",
      status: "CHECKED_IN",
      checkInIso: "2026-06-11",
      checkOutIso: "2026-06-13",
    },
  ],
  rooms: [
    { id: "room-1", housekeepingStatus: "CLEAN" },
    { id: "room-2", housekeepingStatus: "DIRTY" },
  ],
};

describe("computeGridSignature — детерминизм и стабильность", () => {
  it("identical input → identical signature", () => {
    expect(computeGridSignature(BASE)).toBe(computeGridSignature(BASE));
  });

  it("is independent of reservation order", () => {
    const reordered: GridSignatureInput = {
      ...BASE,
      reservations: [...BASE.reservations].reverse(),
    };
    expect(computeGridSignature(reordered)).toBe(computeGridSignature(BASE));
  });

  it("is independent of room order", () => {
    const reordered: GridSignatureInput = {
      ...BASE,
      rooms: [...BASE.rooms].reverse(),
    };
    expect(computeGridSignature(reordered)).toBe(computeGridSignature(BASE));
  });
});

describe("computeGridSignature — чувствительность к изменениям", () => {
  it("changes when a reservation status changes", () => {
    const changed: GridSignatureInput = {
      ...BASE,
      reservations: [
        { ...BASE.reservations[0]!, status: "CHECKED_IN" },
        BASE.reservations[1]!,
      ],
    };
    expect(computeGridSignature(changed)).not.toBe(computeGridSignature(BASE));
  });

  it("changes when reservation dates change (move)", () => {
    const moved: GridSignatureInput = {
      ...BASE,
      reservations: [
        {
          ...BASE.reservations[0]!,
          checkInIso: "2026-06-15",
          checkOutIso: "2026-06-17",
        },
        BASE.reservations[1]!,
      ],
    };
    expect(computeGridSignature(moved)).not.toBe(computeGridSignature(BASE));
  });

  it("changes when a housekeeping status changes (Req 10.7)", () => {
    const hk: GridSignatureInput = {
      ...BASE,
      rooms: [
        { id: "room-1", housekeepingStatus: "INSPECTED" },
        { id: "room-2", housekeepingStatus: "DIRTY" },
      ],
    };
    expect(computeGridSignature(hk)).not.toBe(computeGridSignature(BASE));
  });

  it("changes when a reservation is added", () => {
    const added: GridSignatureInput = {
      ...BASE,
      reservations: [
        ...BASE.reservations,
        {
          id: "r3",
          roomId: "room-1",
          status: "BOOKED",
          checkInIso: "2026-06-14",
          checkOutIso: "2026-06-16",
        },
      ],
    };
    expect(computeGridSignature(added)).not.toBe(computeGridSignature(BASE));
  });

  it("changes when the window changes", () => {
    expect(computeGridSignature({ ...BASE, span: 7 })).not.toBe(
      computeGridSignature(BASE),
    );
    expect(computeGridSignature({ ...BASE, startIso: "2026-06-11" })).not.toBe(
      computeGridSignature(BASE),
    );
  });
});

describe("canonicalGridState — формат строки", () => {
  it("includes window, reservations and rooms sections", () => {
    const s = canonicalGridState(BASE);
    expect(s).toContain("w=2026-06-10/14");
    expect(s).toContain("res=[");
    expect(s).toContain("rooms=[");
  });

  it("produces an empty sections string for empty state", () => {
    const s = canonicalGridState({
      startIso: "2026-06-10",
      span: 14,
      reservations: [],
      rooms: [],
    });
    expect(s).toBe("w=2026-06-10/14;res=[];rooms=[]");
  });
});
