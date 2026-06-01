/**
 * Hotel PMS — unit-тесты валидации Room_Type Server Actions (task 3.1).
 *
 * Покрываем чистую валидацию `createRoomTypeSchema` и
 * `updateRoomTypeSchema` (Req 3.2, 3.3, 3.4, 3.9), плюс резерв
 * локализации (Req 12.13). Сами Server-Action слои с Prisma-запросами
 * на уникальность кода и проверку ссылок Room тестируются интеграционно
 * (фаза 18); здесь — только то, что выполняется без БД.
 *
 * Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.9, 3.10, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  bedTypeSchema,
  createRoomTypeSchema,
  fieldErrorsFromZod,
  localizeRoomTypeError,
  rawRoomTypeFromFormData,
  ROOM_TYPE_BED_TYPES,
  ROOM_TYPE_CAPACITY_MAX,
  ROOM_TYPE_CAPACITY_MIN,
  ROOM_TYPE_CODE_MAX,
  ROOM_TYPE_CODE_MIN,
  ROOM_TYPE_DESCRIPTION_MAX,
  ROOM_TYPE_FALLBACK_LOCALE,
  ROOM_TYPE_NAME_MAX,
  roomTypeCodeSchema,
  shapeRoomTypeInput,
  SUPPORTED_LOCALES,
  updateRoomTypeSchema,
  type RoomTypeErrorKey,
} from "./validation";

const VALID_INPUT = {
  code: "STD_DBL",
  names: {
    ru: "Стандарт двухместный",
    kk: "Стандарт қос орындық",
    en: "Standard Double",
  },
  description: { ru: "Уютный номер", kk: undefined, en: "Cozy room" },
  baseCapacity: 2,
  bedType: "DOUBLE" as const,
};

describe("createRoomTypeSchema — happy path (Req 3.2)", () => {
  it("accepts a fully valid payload", () => {
    const result = createRoomTypeSchema.safeParse(VALID_INPUT);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.code).toBe("STD_DBL");
      expect(result.data.names.ru).toBe("Стандарт двухместный");
      expect(result.data.names.kk).toBe("Стандарт қос орындық");
      expect(result.data.names.en).toBe("Standard Double");
      expect(result.data.baseCapacity).toBe(2);
      expect(result.data.bedType).toBe("DOUBLE");
    }
  });

  it("trims names and drops empty translations to undefined (Req 3.4 fallback)", () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      names: { ru: "  Стандарт  ", kk: "   ", en: "" },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.names.ru).toBe("Стандарт");
      expect(result.data.names.kk).toBeUndefined();
      expect(result.data.names.en).toBeUndefined();
    }
  });

  it("accepts payload without description block", () => {
    const { description: _ignored, ...input } = VALID_INPUT;
    const result = createRoomTypeSchema.safeParse(input);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description).toBeUndefined();
    }
  });
});

describe("roomTypeCodeSchema — Req 3.2 alphabet [A-Z0-9_]{1,32}", () => {
  it.each<[label: string, code: string]>([
    ["lowercase", "std_dbl"],
    ["space", "STD DBL"],
    ["dash", "STD-DBL"],
    ["dot", "STD.DBL"],
    ["cyrillic", "СТАНДАРТ"],
    ["empty", ""],
    [`longer than ${ROOM_TYPE_CODE_MAX}`, "A".repeat(ROOM_TYPE_CODE_MAX + 1)],
    ["non-ASCII printable", "STD_❤"],
  ])("rejects an invalid code: %s", (_label, code) => {
    expect(roomTypeCodeSchema.safeParse(code).success).toBe(false);
  });

  it.each<[label: string, code: string]>([
    [`min length ${ROOM_TYPE_CODE_MIN}`, "A"],
    ["digits only", "1234"],
    ["with underscore", "STD_DBL_KING_001"],
    ["max length 32", "A".repeat(ROOM_TYPE_CODE_MAX)],
  ])("accepts a valid code: %s", (_label, code) => {
    expect(roomTypeCodeSchema.safeParse(code).success).toBe(true);
  });

  it("trims whitespace before validation", () => {
    expect(roomTypeCodeSchema.safeParse("  STD  ").success).toBe(true);
    // After trim only `STD`, well within rules.
    const parsed = roomTypeCodeSchema.parse("  STD  ");
    expect(parsed).toBe("STD");
  });
});

describe("createRoomTypeSchema — Req 3.4 ru is required", () => {
  it("rejects when nameRu is missing", () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      names: { ru: undefined, kk: "Қазақ", en: "English" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.nameRu).toBe("errors.roomType.namesInvalid");
    }
  });

  it("rejects when nameRu is blank after trim", () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      names: { ru: "   ", kk: "Қазақ", en: "English" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.nameRu).toBe("errors.roomType.namesInvalid");
    }
  });

  it(`rejects nameRu longer than ${ROOM_TYPE_NAME_MAX} characters`, () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      names: { ...VALID_INPUT.names, ru: "x".repeat(ROOM_TYPE_NAME_MAX + 1) },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.nameRu).toBe("errors.roomType.namesInvalid");
    }
  });

  it(`rejects nameKk longer than ${ROOM_TYPE_NAME_MAX} characters`, () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      names: { ...VALID_INPUT.names, kk: "x".repeat(ROOM_TYPE_NAME_MAX + 1) },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.nameKk).toBe("errors.roomType.namesInvalid");
    }
  });
});

describe("createRoomTypeSchema — description constraints (Req 3.2)", () => {
  it(`rejects descriptionRu longer than ${ROOM_TYPE_DESCRIPTION_MAX} characters`, () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      description: {
        ru: "x".repeat(ROOM_TYPE_DESCRIPTION_MAX + 1),
        kk: undefined,
        en: undefined,
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors.descriptionRu).toBe("errors.roomType.descriptionInvalid");
    }
  });

  it("accepts description at exact max boundary", () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      description: {
        ru: "x".repeat(ROOM_TYPE_DESCRIPTION_MAX),
        kk: undefined,
        en: undefined,
      },
    });
    expect(result.success).toBe(true);
  });

  it("treats blank description as undefined (Req 3.4 fallback)", () => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      description: { ru: "   ", kk: "", en: undefined },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.description?.ru).toBeUndefined();
      expect(result.data.description?.kk).toBeUndefined();
    }
  });
});

describe("createRoomTypeSchema — baseCapacity range (Req 3.2)", () => {
  it.each([0, -1, ROOM_TYPE_CAPACITY_MAX + 1, 1.5, Number.NaN])(
    "rejects out-of-range or non-integer capacity: %s",
    (capacity) => {
      const result = createRoomTypeSchema.safeParse({
        ...VALID_INPUT,
        baseCapacity: capacity,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        const errors = fieldErrorsFromZod(result.error);
        expect(errors.baseCapacity).toBe("errors.roomType.capacityInvalid");
      }
    },
  );

  it.each([
    ROOM_TYPE_CAPACITY_MIN,
    ROOM_TYPE_CAPACITY_MAX,
    Math.floor((ROOM_TYPE_CAPACITY_MIN + ROOM_TYPE_CAPACITY_MAX) / 2),
  ])("accepts a valid capacity: %s", (capacity) => {
    const result = createRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      baseCapacity: capacity,
    });
    expect(result.success).toBe(true);
  });
});

describe("bedTypeSchema — Req 3.2 enum", () => {
  it("accepts every known BedType value", () => {
    for (const value of ROOM_TYPE_BED_TYPES) {
      expect(bedTypeSchema.safeParse(value).success).toBe(true);
    }
  });

  it.each(["", "single", "QUEEN_SIZE", "BED"])(
    "rejects an unknown BedType: %s",
    (value) => {
      expect(bedTypeSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("updateRoomTypeSchema — id is required (Req 3.1)", () => {
  it("requires a UUID id", () => {
    const result = updateRoomTypeSchema.safeParse({
      ...VALID_INPUT,
      id: "not-a-uuid",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a UUID id and the same shape as create", () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const result = updateRoomTypeSchema.safeParse({ ...VALID_INPUT, id });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.id).toBe(id);
    }
  });
});

describe("fieldErrorsFromZod — collapses to one error per field", () => {
  it("returns one error per offending field even when zod emits several", () => {
    const result = createRoomTypeSchema.safeParse({
      code: "bad code",
      names: { ru: "x".repeat(ROOM_TYPE_NAME_MAX + 1), kk: "ok", en: "ok" },
      description: {
        ru: "x".repeat(ROOM_TYPE_DESCRIPTION_MAX + 1),
        kk: undefined,
        en: undefined,
      },
      baseCapacity: 99,
      bedType: "BAD",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const errors = fieldErrorsFromZod(result.error);
      expect(errors).toEqual({
        code: "errors.roomType.codeInvalid",
        nameRu: "errors.roomType.namesInvalid",
        descriptionRu: "errors.roomType.descriptionInvalid",
        baseCapacity: "errors.roomType.capacityInvalid",
        bedType: "errors.roomType.bedTypeInvalid",
      });
    }
  });
});

describe("localizeRoomTypeError — fallback to ru (Req 12.13)", () => {
  it("returns ru by default", () => {
    const ru = localizeRoomTypeError("errors.roomType.codeInvalid");
    expect(ru).toBe(
      localizeRoomTypeError(
        "errors.roomType.codeInvalid",
        ROOM_TYPE_FALLBACK_LOCALE,
      ),
    );
  });

  it("supports kk and en for referencedByRoom", () => {
    expect(
      localizeRoomTypeError("errors.roomType.referencedByRoom", "en"),
    ).toMatch(/at least one room/i);
    expect(
      localizeRoomTypeError("errors.roomType.referencedByRoom", "kk"),
    ).toMatch(/бөлме/u);
  });

  it("falls back to ru for an unknown key", () => {
    const unknownKey = "errors.roomType.totallyNotAKey" as RoomTypeErrorKey;
    expect(localizeRoomTypeError(unknownKey, "en")).toBe(
      localizeRoomTypeError("errors.roomType.unknown", "ru"),
    );
  });
});

describe("shapeRoomTypeInput / rawRoomTypeFromFormData", () => {
  it("groups flat form fields into nested names/description maps", () => {
    const form = new FormData();
    form.set("code", "STD");
    form.set("nameRu", "Стандарт");
    form.set("nameKk", "Стандарт қаз");
    form.set("nameEn", "Standard");
    form.set("descriptionRu", "Описание");
    form.set("baseCapacity", "2");
    form.set("bedType", "DOUBLE");

    const raw = rawRoomTypeFromFormData(form);
    const shaped = shapeRoomTypeInput(raw);
    expect(shaped.code).toBe("STD");
    expect(shaped.names).toEqual({
      ru: "Стандарт",
      kk: "Стандарт қаз",
      en: "Standard",
    });
    expect(shaped.description).toEqual({
      ru: "Описание",
      kk: undefined,
      en: undefined,
    });
    expect(shaped.baseCapacity).toBe(2);
    expect(shaped.bedType).toBe("DOUBLE");
  });

  it("omits description when no description fields are present", () => {
    const form = new FormData();
    form.set("code", "STD");
    form.set("nameRu", "Стандарт");
    form.set("baseCapacity", "1");
    form.set("bedType", "SINGLE");

    const raw = rawRoomTypeFromFormData(form);
    const shaped = shapeRoomTypeInput(raw);
    expect(shaped.description).toBeUndefined();
  });

  it("converts empty baseCapacity to NaN so schema reports capacityInvalid", () => {
    const form = new FormData();
    form.set("baseCapacity", "");
    const raw = rawRoomTypeFromFormData(form);
    const shaped = shapeRoomTypeInput(raw);
    expect(Number.isNaN(shaped.baseCapacity)).toBe(true);
  });
});

describe("SUPPORTED_LOCALES — canonical locale ordering", () => {
  it("matches the runtime locale enum", () => {
    expect([...SUPPORTED_LOCALES]).toEqual(["ru", "kk", "en"]);
  });
});
