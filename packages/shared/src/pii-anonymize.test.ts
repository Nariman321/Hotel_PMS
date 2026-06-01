import { describe, expect, it } from "vitest";

import {
  ANONYMIZED_DATE_OF_BIRTH,
  ANONYMIZED_DOCUMENT,
  anonymizedGuestValues,
} from "./pii-anonymize.js";

/**
 * Тесты плейсхолдеров анонимизации Guest (Req 21.3).
 */

describe("anonymizedGuestValues (Req 21.3)", () => {
  const v = anonymizedGuestValues("abc-123");

  it("ФИО → АНОНИМ-{guestId}", () => {
    expect(v.lastName).toBe("АНОНИМ-abc-123");
    expect(v.firstName).toBe("АНОНИМ-abc-123");
  });

  it("отчество и гражданство → пустая строка", () => {
    expect(v.middleName).toBe("");
    expect(v.citizenship).toBe("");
  });

  it("дата рождения → 1900-01-01", () => {
    expect(v.dateOfBirthIso).toBe("1900-01-01");
    expect(ANONYMIZED_DATE_OF_BIRTH).toBe("1900-01-01");
  });

  it("документ → АНОНИМ", () => {
    expect(v.documentType).toBe(ANONYMIZED_DOCUMENT);
    expect(v.documentNumber).toBe(ANONYMIZED_DOCUMENT);
  });

  it("email и phone → null", () => {
    expect(v.email).toBeNull();
    expect(v.phone).toBeNull();
  });

  it("isAnonymized = true", () => {
    expect(v.isAnonymized).toBe(true);
  });

  it("детерминирован", () => {
    expect(anonymizedGuestValues("x")).toEqual(anonymizedGuestValues("x"));
  });
});
