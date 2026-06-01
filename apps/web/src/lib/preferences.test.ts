/**
 * Hotel PMS — unit-тесты `lib/preferences.ts` (task 2.10).
 *
 * Покрывают чистую логику парсинга cookie без поднятия Next.js рантайма.
 * Цель — закрепить инварианты Req 12.4, 12.6, 12.13 и Req 14.2/14.4:
 *   - неизвестное / отсутствующее значение локали → fallback `ru`;
 *   - неизвестное / отсутствующее значение темы → `null` (следовать системе);
 *   - набор поддерживаемых локалей и тем стабилен.
 */

import { describe, expect, it } from "vitest";

import {
  FALLBACK_LOCALE,
  SUPPORTED_LOCALES,
  SUPPORTED_THEMES,
  isSupportedLocale,
  isSupportedTheme,
  parseLocaleCookie,
  parseThemeCookie,
} from "@/lib/preferences";

describe("isSupportedLocale", () => {
  it("принимает только ru/kk/en", () => {
    expect(isSupportedLocale("ru")).toBe(true);
    expect(isSupportedLocale("kk")).toBe(true);
    expect(isSupportedLocale("en")).toBe(true);
  });

  it.each(["", "RU", "fr", "ru-RU", " ru ", null, undefined, 1, {}])(
    "отклоняет невалидное значение %p",
    (input) => {
      expect(isSupportedLocale(input)).toBe(false);
    },
  );
});

describe("parseLocaleCookie", () => {
  it("возвращает локаль из cookie, если она поддерживается", () => {
    expect(parseLocaleCookie("kk")).toBe("kk");
    expect(parseLocaleCookie("en")).toBe("en");
    expect(parseLocaleCookie("ru")).toBe("ru");
  });

  it("Req 12.13: при отсутствии или мусорном значении возвращает ru", () => {
    expect(parseLocaleCookie(undefined)).toBe(FALLBACK_LOCALE);
    expect(parseLocaleCookie(null)).toBe(FALLBACK_LOCALE);
    expect(parseLocaleCookie("")).toBe(FALLBACK_LOCALE);
    expect(parseLocaleCookie("xx")).toBe(FALLBACK_LOCALE);
    expect(parseLocaleCookie("ru-RU")).toBe(FALLBACK_LOCALE);
  });
});

describe("isSupportedTheme", () => {
  it("принимает только light и dark", () => {
    expect(isSupportedTheme("light")).toBe(true);
    expect(isSupportedTheme("dark")).toBe(true);
  });

  it.each(["", "system", "Light", "DARK", null, undefined, 0])(
    "отклоняет невалидное значение %p",
    (input) => {
      expect(isSupportedTheme(input)).toBe(false);
    },
  );
});

describe("parseThemeCookie", () => {
  it("возвращает тему из cookie, если она поддерживается", () => {
    expect(parseThemeCookie("light")).toBe("light");
    expect(parseThemeCookie("dark")).toBe("dark");
  });

  it("Req 14.4: при отсутствии или мусорном значении возвращает null (system)", () => {
    expect(parseThemeCookie(undefined)).toBe(null);
    expect(parseThemeCookie(null)).toBe(null);
    expect(parseThemeCookie("")).toBe(null);
    expect(parseThemeCookie("system")).toBe(null);
    expect(parseThemeCookie("Light")).toBe(null);
  });
});

describe("supported lists", () => {
  it("закрытое перечисление локалей соответствует Req 12.1", () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual(["en", "kk", "ru"]);
  });

  it("закрытое перечисление тем соответствует Req 14.2", () => {
    expect([...SUPPORTED_THEMES].sort()).toEqual(["dark", "light"]);
  });
});
