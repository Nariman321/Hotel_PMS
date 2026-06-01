/**
 * Hotel PMS — unit-тесты `returnTo` sanitizer (task 2.7).
 *
 * Чистая функция `sanitizeReturnTo` — единственная тестируемая в Node
 * часть task 2.7 (middleware/auth-обвязка требует Next.js runtime и
 * покрывается интеграционным harness в фазе 18). Здесь проверяем
 * open-redirect защиту из Req 2.10: принимаем безопасные внутренние
 * относительные пути, отклоняем абсолютные/внешние/протокол-относительные
 * и малформенные значения, падая в безопасный fallback.
 *
 * Validates: Requirements 2.9, 2.10
 */

import { describe, expect, it } from "vitest";

import { DEFAULT_RETURN_TO, sanitizeReturnTo } from "@/lib/return-to";

describe("sanitizeReturnTo — accepts safe internal paths", () => {
  it("accepts a simple relative path", () => {
    expect(sanitizeReturnTo("/grand-almaty/reservations")).toBe(
      "/grand-almaty/reservations",
    );
  });

  it("preserves query string and hash", () => {
    expect(sanitizeReturnTo("/grand-almaty/grid?range=14#today")).toBe(
      "/grand-almaty/grid?range=14#today",
    );
  });

  it("accepts the bare root path", () => {
    expect(sanitizeReturnTo("/")).toBe("/");
  });

  it("normalizes traversal segments to a clean path", () => {
    // `/a/../b` сворачивается в `/b` — путь остаётся внутренним.
    expect(sanitizeReturnTo("/grand-almaty/../grand-almaty/rooms")).toBe(
      "/grand-almaty/rooms",
    );
  });

  it("keeps percent-encoded but valid paths", () => {
    expect(
      sanitizeReturnTo("/grand-almaty/guests?q=%D0%98%D0%B2%D0%B0%D0%BD"),
    ).toBe("/grand-almaty/guests?q=%D0%98%D0%B2%D0%B0%D0%BD");
  });
});

describe("sanitizeReturnTo — rejects open-redirect vectors", () => {
  it("rejects absolute http/https URLs", () => {
    expect(sanitizeReturnTo("https://evil.example/phish")).toBe(
      DEFAULT_RETURN_TO,
    );
    expect(sanitizeReturnTo("http://evil.example")).toBe(DEFAULT_RETURN_TO);
  });

  it("rejects protocol-relative URLs (//evil.com)", () => {
    expect(sanitizeReturnTo("//evil.com")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("//evil.com/path")).toBe(DEFAULT_RETURN_TO);
  });

  it("rejects backslash bypass (/\\evil.com and mixed)", () => {
    expect(sanitizeReturnTo("/\\evil.com")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("/path\\to\\thing")).toBe(DEFAULT_RETURN_TO);
  });

  it("rejects non-http schemes", () => {
    expect(sanitizeReturnTo("javascript:alert(1)")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("data:text/html,evil")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("mailto:a@b.kz")).toBe(DEFAULT_RETURN_TO);
  });

  it("rejects values not starting with a slash", () => {
    expect(sanitizeReturnTo("grand-almaty/rooms")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("evil.example")).toBe(DEFAULT_RETURN_TO);
  });

  it("rejects CRLF / control characters (header injection)", () => {
    expect(sanitizeReturnTo("/path\r\nSet-Cookie: x=1")).toBe(
      DEFAULT_RETURN_TO,
    );
    expect(sanitizeReturnTo("/path\nLocation: //evil")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("/path\u0000")).toBe(DEFAULT_RETURN_TO);
  });

  it("rejects /login and /logout to avoid redirect loops", () => {
    expect(sanitizeReturnTo("/login")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("/login?returnTo=/x")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("/logout")).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo("/login/anything")).toBe(DEFAULT_RETURN_TO);
  });
});

describe("sanitizeReturnTo — empty and edge-case values", () => {
  it("returns fallback for null / undefined", () => {
    expect(sanitizeReturnTo(null)).toBe(DEFAULT_RETURN_TO);
    expect(sanitizeReturnTo(undefined)).toBe(DEFAULT_RETURN_TO);
  });

  it("returns fallback for empty string", () => {
    expect(sanitizeReturnTo("")).toBe(DEFAULT_RETURN_TO);
  });

  it("returns fallback for over-long input", () => {
    const huge = `/${"a".repeat(2100)}`;
    expect(sanitizeReturnTo(huge)).toBe(DEFAULT_RETURN_TO);
  });

  it("keeps a malformed-but-relative percent-encoding (still same-origin)", () => {
    // `%ZZ` — невалидное percent-кодирование, но WHATWG URL-парсер
    // оставляет его литералом и путь остаётся внутренним того же origin,
    // поэтому open-redirect не возникает и значение принимается как есть.
    expect(sanitizeReturnTo("/path%ZZbad")).toBe("/path%ZZbad");
  });
});

describe("sanitizeReturnTo — custom fallback (tenant dashboard)", () => {
  it("uses the provided fallback when input is invalid", () => {
    expect(sanitizeReturnTo("https://evil.example", "/grand-almaty")).toBe(
      "/grand-almaty",
    );
  });

  it("ignores the fallback when input is a valid internal path", () => {
    expect(sanitizeReturnTo("/grand-almaty/rooms", "/grand-almaty")).toBe(
      "/grand-almaty/rooms",
    );
  });
});
