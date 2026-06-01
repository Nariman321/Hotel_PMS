/**
 * Hotel PMS — unit-тесты валидации Folio-операций (tasks 6.6–6.11).
 *
 * Validates: Requirements 9.3, 9.4, 9.8, 9.9, 9.15, 9.16, 9.19, 9.22, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  addChargeSchema,
  CHARGE_NOTE_MAX,
  CHARGE_TITLE_MAX,
  fieldErrorsFromZod,
  KASPI_REFERENCE_MAX,
  localizeFolioError,
  registerPaymentSchema,
  reverseSchema,
  REVERSE_REASON_MAX,
  type FolioErrorKey,
} from "./folio-validation";

const FOLIO_ID = "11111111-1111-4111-8111-111111111111";
const OP_ID = "22222222-2222-4222-8222-222222222222";

// =========================================================================
// addChargeSchema (Req 9.15, 9.16)
// =========================================================================

describe("addChargeSchema — Req 9.15, 9.16", () => {
  const valid = {
    folioId: FOLIO_ID,
    title: "Мини-бар",
    category: "FOOD_BEVERAGE",
    amount: "2500.00",
    note: "2 напитка",
  };

  it("accepts a valid ad-hoc charge", () => {
    expect(addChargeSchema.safeParse(valid).success).toBe(true);
  });

  it("accepts without a note", () => {
    const { note: _n, ...rest } = valid;
    expect(addChargeSchema.safeParse(rest).success).toBe(true);
  });

  it.each(["LODGING", "FOOD_BEVERAGE", "OTHER"])(
    "accepts category %s",
    (category) => {
      expect(addChargeSchema.safeParse({ ...valid, category }).success).toBe(
        true,
      );
    },
  );

  it("rejects an unknown category", () => {
    const result = addChargeSchema.safeParse({ ...valid, category: "MISC" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).category).toBe(
        "errors.folioOp.categoryInvalid",
      );
    }
  });

  it.each(["", "x".repeat(CHARGE_TITLE_MAX + 1)])(
    "rejects invalid title %s",
    (title) => {
      const result = addChargeSchema.safeParse({ ...valid, title });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(fieldErrorsFromZod(result.error).title).toBe(
          "errors.folioOp.titleInvalid",
        );
      }
    },
  );

  it.each(["0", "0.00", "-5", "1000000000", "10.123"])(
    "rejects invalid amount %s",
    (amount) => {
      const result = addChargeSchema.safeParse({ ...valid, amount });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(fieldErrorsFromZod(result.error).amount).toBe(
          "errors.folioOp.amountInvalid",
        );
      }
    },
  );

  it("accepts boundary amounts 0.01 and 999 999 999.99", () => {
    expect(
      addChargeSchema.safeParse({ ...valid, amount: "0.01" }).success,
    ).toBe(true);
    expect(
      addChargeSchema.safeParse({ ...valid, amount: "999999999.99" }).success,
    ).toBe(true);
  });

  it("rejects a note longer than max", () => {
    const result = addChargeSchema.safeParse({
      ...valid,
      note: "x".repeat(CHARGE_NOTE_MAX + 1),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).note).toBe(
        "errors.folioOp.noteInvalid",
      );
    }
  });
});

// =========================================================================
// registerPaymentSchema (Req 9.3, 9.4, 9.8, 9.9)
// =========================================================================

describe("registerPaymentSchema — Req 9.3, 9.4, 9.8, 9.9", () => {
  const valid = { folioId: FOLIO_ID, method: "CASH", amount: "5000.00" };

  it("accepts a valid payment", () => {
    expect(registerPaymentSchema.safeParse(valid).success).toBe(true);
  });

  it.each(["CASH", "CARD", "BANK_TRANSFER", "KASPI"])(
    "accepts method %s",
    (method) => {
      expect(
        registerPaymentSchema.safeParse({ ...valid, method }).success,
      ).toBe(true);
    },
  );

  it("rejects an unknown method", () => {
    const result = registerPaymentSchema.safeParse({
      ...valid,
      method: "BITCOIN",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).method).toBe(
        "errors.folioOp.methodInvalid",
      );
    }
  });

  it("accepts a KASPI reference up to 64 chars", () => {
    expect(
      registerPaymentSchema.safeParse({
        ...valid,
        method: "KASPI",
        kaspiReference: "x".repeat(KASPI_REFERENCE_MAX),
      }).success,
    ).toBe(true);
  });

  it("rejects a KASPI reference longer than 64 chars (Req 9.9)", () => {
    const result = registerPaymentSchema.safeParse({
      ...valid,
      method: "KASPI",
      kaspiReference: "x".repeat(KASPI_REFERENCE_MAX + 1),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).kaspiReference).toBe(
        "errors.folioOp.kaspiReferenceInvalid",
      );
    }
  });

  it("normalizes empty kaspiReference to undefined", () => {
    const result = registerPaymentSchema.safeParse({
      ...valid,
      method: "KASPI",
      kaspiReference: "",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.kaspiReference).toBeUndefined();
    }
  });

  it.each(["0", "-1", "1000000000", "1.234"])(
    "rejects invalid amount %s",
    (amount) => {
      expect(
        registerPaymentSchema.safeParse({ ...valid, amount }).success,
      ).toBe(false);
    },
  );
});

// =========================================================================
// reverseSchema (Req 9.19, 9.22)
// =========================================================================

describe("reverseSchema — Req 9.19, 9.22", () => {
  const valid = { id: OP_ID, amount: "1000.00", reason: "Ошибка кассира" };

  it("accepts a valid reversal", () => {
    expect(reverseSchema.safeParse(valid).success).toBe(true);
  });

  it.each(["0", "-1", "1.234"])("rejects invalid amount %s", (amount) => {
    expect(reverseSchema.safeParse({ ...valid, amount }).success).toBe(false);
  });

  it("rejects empty reason", () => {
    const result = reverseSchema.safeParse({ ...valid, reason: "" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error).reason).toBe(
        "errors.folioOp.reasonInvalid",
      );
    }
  });

  it("rejects a reason longer than max", () => {
    expect(
      reverseSchema.safeParse({
        ...valid,
        reason: "x".repeat(REVERSE_REASON_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it("rejects a non-UUID id", () => {
    expect(reverseSchema.safeParse({ ...valid, id: "x" }).success).toBe(false);
  });
});

// =========================================================================
// localizeFolioError — i18n fallback (Req 12.13)
// =========================================================================

describe("localizeFolioError — fallback на ru (Req 12.13)", () => {
  const KEYS: FolioErrorKey[] = [
    "errors.folioOp.titleInvalid",
    "errors.folioOp.categoryInvalid",
    "errors.folioOp.amountInvalid",
    "errors.folioOp.noteInvalid",
    "errors.folioOp.methodInvalid",
    "errors.folioOp.kaspiReferenceInvalid",
    "errors.folioOp.reasonInvalid",
    "errors.folioOp.folioNotFound",
    "errors.folioOp.folioNotWritable",
    "errors.folioOp.paymentExceedsCharges",
    "errors.folioOp.reverseExceedsOriginal",
    "errors.folioOp.alreadyReversed",
    "errors.folioOp.notFound",
    "errors.folioOp.forbidden",
    "errors.folioOp.unknown",
  ];

  it("has ru/kk/en for every key", () => {
    for (const key of KEYS) {
      expect(localizeFolioError(key, "ru").length).toBeGreaterThan(0);
      expect(localizeFolioError(key, "kk").length).toBeGreaterThan(0);
      expect(localizeFolioError(key, "en").length).toBeGreaterThan(0);
    }
  });

  it("falls back to ru for an unknown locale", () => {
    const ru = localizeFolioError("errors.folioOp.amountInvalid", "ru");
    // @ts-expect-error — намеренно невалидный locale.
    expect(localizeFolioError("errors.folioOp.amountInvalid", "fr")).toBe(ru);
  });

  it("falls back to unknown(ru) for an unknown key", () => {
    const fallback = localizeFolioError("errors.folioOp.unknown", "ru");
    // @ts-expect-error — намеренно невалидный ключ.
    expect(localizeFolioError("errors.folioOp.nope", "en")).toBe(fallback);
  });
});
