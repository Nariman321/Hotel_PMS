import { describe, expect, it } from "vitest";

import { UTF8_BOM, csvField, toCsv, toCsvWithBom } from "./export-csv";

/**
 * Тесты CSV-экспорта отчётов (task 11.10, Req 15.15).
 */

describe("csvField (RFC 4180)", () => {
  it("не экранирует простые значения", () => {
    expect(csvField("abc")).toBe("abc");
    expect(csvField(123)).toBe("123");
  });
  it("экранирует запятые и кавычки", () => {
    expect(csvField("a,b")).toBe('"a,b"');
    expect(csvField('he said "hi"')).toBe('"he said ""hi"""');
  });
  it("экранирует переводы строк", () => {
    expect(csvField("a\nb")).toBe('"a\nb"');
  });
});

describe("toCsv", () => {
  it("собирает заголовок и строки через CRLF", () => {
    const csv = toCsv(
      ["Дата", "Сумма"],
      [
        ["2026-01-01", "10000.00"],
        ["2026-01-02", "20000.50"],
      ],
    );
    expect(csv).toBe(
      "Дата,Сумма\r\n2026-01-01,10000.00\r\n2026-01-02,20000.50",
    );
  });

  it("суммы с точкой как десятичным разделителем (Req 15.15)", () => {
    const csv = toCsv(["amount"], [["1234.56"]]);
    expect(csv).toContain("1234.56");
    expect(csv).not.toContain("1234,56");
  });
});

describe("toCsvWithBom", () => {
  it("добавляет BOM в начало", () => {
    const csv = toCsvWithBom(["a"], [["1"]]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
  });
});
