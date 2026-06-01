import { describe, expect, it } from "vitest";

import {
  ROOM_RANGE_MAX,
  bulkRoomsSchema,
  fieldErrorsFromZod,
  localizeBulkRoomsError,
  roomNumbersForRange,
} from "./rooms-validation";

/**
 * Тесты валидации шага ROOMS (task 9.4, Req 18.8–18.11).
 */

const validUuid = "11111111-1111-1111-1111-111111111111";
const valid = {
  roomTypeId: validUuid,
  rangeStart: 101,
  rangeEnd: 120,
  floor: 1,
};

describe("bulkRoomsSchema (Req 18.8)", () => {
  it("принимает валидный диапазон", () => {
    expect(bulkRoomsSchema.safeParse(valid).success).toBe(true);
  });

  it("принимает диапазон из одного номера (start == end)", () => {
    expect(
      bulkRoomsSchema.safeParse({ ...valid, rangeStart: 101, rangeEnd: 101 })
        .success,
    ).toBe(true);
  });

  it("отклоняет end < start", () => {
    const r = bulkRoomsSchema.safeParse({
      ...valid,
      rangeStart: 120,
      rangeEnd: 101,
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(fieldErrorsFromZod(r.error).rangeEnd).toBe(
        "errors.onboarding.rooms.rangeEndInvalid",
      );
    }
  });

  it("принимает ровно 200 номеров", () => {
    expect(
      bulkRoomsSchema.safeParse({ ...valid, rangeStart: 1, rangeEnd: 200 })
        .success,
    ).toBe(true);
  });

  it("отклоняет диапазон длиннее 200 (Req 18.8)", () => {
    const r = bulkRoomsSchema.safeParse({
      ...valid,
      rangeStart: 1,
      rangeEnd: 201,
    });
    expect(r.success).toBe(false);
  });

  it("отклоняет этаж вне −5..200 (Req 18.8)", () => {
    expect(bulkRoomsSchema.safeParse({ ...valid, floor: -6 }).success).toBe(
      false,
    );
    expect(bulkRoomsSchema.safeParse({ ...valid, floor: 201 }).success).toBe(
      false,
    );
  });

  it("принимает граничные этажи −5 и 200", () => {
    expect(bulkRoomsSchema.safeParse({ ...valid, floor: -5 }).success).toBe(
      true,
    );
    expect(bulkRoomsSchema.safeParse({ ...valid, floor: 200 }).success).toBe(
      true,
    );
  });

  it("отклоняет дробный этаж", () => {
    expect(bulkRoomsSchema.safeParse({ ...valid, floor: 1.5 }).success).toBe(
      false,
    );
  });

  it("отклоняет некорректный roomTypeId", () => {
    expect(
      bulkRoomsSchema.safeParse({ ...valid, roomTypeId: "nope" }).success,
    ).toBe(false);
  });
});

describe("roomNumbersForRange", () => {
  it("генерирует подряд идущие строки-номера", () => {
    expect(roomNumbersForRange(101, 104)).toEqual(["101", "102", "103", "104"]);
  });

  it("один номер для start == end", () => {
    expect(roomNumbersForRange(7, 7)).toEqual(["7"]);
  });

  it("длина соответствует размеру диапазона", () => {
    expect(roomNumbersForRange(1, ROOM_RANGE_MAX)).toHaveLength(ROOM_RANGE_MAX);
  });
});

describe("localizeBulkRoomsError (Req 12.13)", () => {
  it("локализует и падает на ru", () => {
    expect(
      localizeBulkRoomsError("errors.onboarding.rooms.numbersTaken", "en"),
    ).toContain("already exist");
    expect(
      localizeBulkRoomsError(
        "errors.onboarding.rooms.needAtLeastOne",
        "fr" as never,
      ),
    ).toContain("хотя бы один");
  });
});
