"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { sanitizeReturnTo } from "@/lib/return-to";
import {
  LOCALE_COOKIE_NAME,
  PREFERENCE_COOKIE_MAX_AGE_SECONDS,
  THEME_COOKIE_NAME,
  isSupportedLocale,
  isSupportedTheme,
} from "@/lib/preferences";

/**
 * Hotel PMS — Server Actions переключателей темы и локали для
 * неаутентифицированных экранов (task 2.10, Req 12.6).
 *
 * Прогрессивное усиление: формы PreferencesBar отправляются обычным
 * POST'ом на эти Server Actions без необходимости в JS-обработчиках —
 * `<form action={...}>` достаточно. Это даёт работоспособный UI на
 * экранах login/register даже при отключённом JS, и ARIA-семантика
 * `<button type="submit">` сохраняется с focus visibility и keyboard-
 * управлением (Req 14.10–14.12).
 *
 * Что делает action:
 *   1. Валидирует входное значение из FormData. Невалидное значение
 *      отвергается без записи cookie (Req 12.4: «не изменять состояние
 *      данных»). Серверная валидация — источник правды; клиент-side
 *      `<select>` ограничивает только UX.
 *   2. Записывает cookie с атрибутами Path=/, SameSite=Lax, 1 год,
 *      без HttpOnly: клиентский bootstrap-скрипт темы должен читать
 *      cookie до первой отрисовки, чтобы избежать FOUC. Ни локаль, ни
 *      тема не являются секретами.
 *   3. Редиректит обратно на текущий URL (через заголовок Referer,
 *      санитайзенный анти-open-redirect функцией `sanitizeReturnTo`).
 *      Поведение совпадает с примером design.md §16.3.
 *
 * Аутентифицированный персистенс (`User.preferredLocale/preferredTheme`)
 * сюда НЕ входит: на /login и /register-tenant пользователя ещё нет.
 * Сохранение в профиле для авторизованных экранов появится в задачах
 * 12.3 (тема) и 12.8 (локаль).
 *
 * NEXT_REDIRECT. `redirect(...)` бросает специальное исключение Next.js
 * вне try/catch — иначе catch проглотит сигнал. Здесь критичных
 * операций до redirect'а нет, но всё равно держим вызов в самом конце
 * функции, без try-обёртки.
 */

/** Defensive Referer fallback, если заголовок отсутствует. */
const DEFAULT_REFERER = "/";

/**
 * Извлекает безопасный путь возврата: предпочитаем явное скрытое поле
 * `returnTo`, иначе Referer; в конце санитайзим `sanitizeReturnTo` —
 * только внутренние относительные пути проходят, остальное → "/".
 */
function resolveReturnTo(formData: FormData): string {
  const explicit = formData.get("returnTo");
  if (typeof explicit === "string" && explicit.length > 0) {
    return sanitizeReturnTo(explicit);
  }
  // Next 14 sync `headers()` (см. apps/web/src/lib/tenant.ts).
  const referer = headers().get("referer") ?? DEFAULT_REFERER;
  // `Referer` — абсолютный URL; превращаем в pathname+search того же
  // origin, иначе sanitizeReturnTo отбрасывает его как внешний.
  try {
    const url = new URL(referer);
    return sanitizeReturnTo(`${url.pathname}${url.search}`);
  } catch {
    return sanitizeReturnTo(DEFAULT_REFERER);
  }
}

/**
 * Установить локаль интерфейса для неаутентифицированных экранов
 * (Req 12.6). Невалидное значение → cookie не пишется, текущий язык
 * сохраняется (Req 12.4).
 */
export async function setLocaleAction(formData: FormData): Promise<void> {
  const value = formData.get("locale");
  const returnTo = resolveReturnTo(formData);

  if (isSupportedLocale(value)) {
    const jar = cookies();
    jar.set(LOCALE_COOKIE_NAME, value, {
      path: "/",
      sameSite: "lax",
      maxAge: PREFERENCE_COOKIE_MAX_AGE_SECONDS,
    });
  }
  // Перенаправляем независимо от валидности: пользователь должен
  // получить визуальный отклик и не остаться на blank Server Action URL.
  redirect(returnTo);
}

/**
 * Установить тему оформления (LIGHT/DARK) для неаутентифицированных
 * экранов (Req 14.2, 14.4). Невалидное значение → cookie не пишется
 * (Req 14.4 трактуем как «откатиться к системному значению только при
 * явной очистке»; здесь же мы просто игнорируем мусор).
 */
export async function setThemeAction(formData: FormData): Promise<void> {
  const value = formData.get("theme");
  const returnTo = resolveReturnTo(formData);

  if (isSupportedTheme(value)) {
    const jar = cookies();
    jar.set(THEME_COOKIE_NAME, value, {
      path: "/",
      sameSite: "lax",
      maxAge: PREFERENCE_COOKIE_MAX_AGE_SECONDS,
    });
  }
  redirect(returnTo);
}
