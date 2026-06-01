import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";

import en from "./messages/en.json";
import kk from "./messages/kk.json";
import ru from "./messages/ru.json";

/**
 * Hotel PMS — конфигурация next-intl на стороне сервера (task 12.8,
 * Req 12.1, 12.2, 12.3, 12.5, 12.13).
 *
 * Локаль берётся из cookie `NEXT_LOCALE` (тот же источник, что у
 * самописного механизма — миграция бесшовна). `parseLocaleCookie`
 * откатывает невалидное значение на `ru` (Req 12.5, 12.13). Сообщения
 * собираются из статических JSON-каталогов `ru/kk/en`; недостающие ключи
 * резолвятся через `ru` как fallback-каталог (Req 12.13).
 */
const MESSAGES = { ru, kk, en } as const;

/** Резервный каталог (ru) для отсутствующих переводов (Req 12.13). */
const FALLBACK = ru;

/** Глубокий merge: ключи из `base` (ru) дополняются `override`. */
function mergeMessages(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = out[key];
    if (
      baseValue &&
      typeof baseValue === "object" &&
      !Array.isArray(baseValue) &&
      value &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      out[key] = mergeMessages(
        baseValue as Record<string, unknown>,
        value as Record<string, unknown>,
      );
    } else {
      out[key] = value;
    }
  }
  return out;
}

export default getRequestConfig(async () => {
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);
  const localeMessages = MESSAGES[locale] as Record<string, unknown>;
  // ru-каталог как база → переведённый каталог поверх (Req 12.13).
  const messages =
    locale === "ru"
      ? FALLBACK
      : mergeMessages(FALLBACK as Record<string, unknown>, localeMessages);
  return { locale, messages };
});
