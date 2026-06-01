import { describe, expect, it } from "vitest";

import { maskEmail } from "./pii.js";

/**
 * Тесты маскирования email для аудита (Req 19.26, 19.28, 21.9).
 */

describe("maskEmail", () => {
  it("маскирует пример из требования i***@d***.kz", () => {
    expect(maskEmail("ivan@domain.kz")).toBe("i***@d*****.kz");
  });

  it("сохраняет TLD, маскирует локальную часть и домен", () => {
    expect(maskEmail("a@b.com")).toBe("a@b.com");
    expect(maskEmail("alice@example.com")).toBe("a****@e******.com");
  });

  it("многоуровневый домен: маскирует все метки кроме TLD", () => {
    expect(maskEmail("user@mail.company.kz")).toBe("u***@m***.c******.kz");
  });

  it("односимвольная локальная часть", () => {
    expect(maskEmail("x@y.kz")).toBe("x@y.kz");
  });

  it("строка без @ маскируется целиком", () => {
    expect(maskEmail("notanemail")).toBe("n*********");
  });

  it("пустая строка → пустая", () => {
    expect(maskEmail("")).toBe("");
  });
});
