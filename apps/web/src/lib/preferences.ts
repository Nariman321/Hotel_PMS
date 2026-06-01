/**
 * Hotel PMS — preferences (locale + theme) primitives для неаутентифицированных
 * экранов (task 2.10, Req 12.6).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, NextAuth, Prisma и
 * `server-only`: его одинаково корректно импортируют:
 *   - Server Components (`app/layout.tsx`) — для чтения cookie на SSR;
 *   - Server Action (`components/preferences-bar/actions.ts`) — для
 *     валидации входа формы и записи cookie;
 *   - Client Components — для проверки/нарративных меток;
 *   - vitest-тесты в обычном Node-окружении.
 *
 * Стратегия (выбор для task 2.10):
 *   - Тема и локаль на неаутентифицированных экранах хранятся в cookie
 *     (без сессии). Для аутентифицированных пользователей источником
 *     правды остаётся профиль (`User.preferredTheme/preferredLocale`),
 *     но это работает уже после задач 12.3/12.8.
 *   - Имя cookie локали — `NEXT_LOCALE`. Это канон next-intl и пример из
 *     design.md §16.3 (`cookies().set('NEXT_LOCALE', ...)`). Так миграция
 *     на next-intl в task 12.8 не потребует переноса cookie.
 *   - Имя cookie темы — `pms_theme`. design.md §17.3 не фиксирует имя
 *     (там storage делегирован `next-themes` localStorage). Префикс
 *     `pms_` помечает наш собственный домен; задача 12.3 при желании
 *     либо настроит `next-themes` с cookie-storage на это же имя,
 *     либо унаследует значение и переключится на localStorage —
 *     surface area для замены минимальный.
 *   - Атрибуты cookie: `Path=/`, `SameSite=Lax`, `Max-Age = 1 год`,
 *     БЕЗ `HttpOnly` — клиентский bootstrap-скрипт темы должен читать
 *     значение перед первой отрисовкой, чтобы избежать FOUC. Это безопасно:
 *     ни локаль, ни тема не являются секретами и не дают авторизации.
 *     Не выставляем `Secure`: dev-окружение работает по http; production
 *     ставит флаг через прокси/edge-конфигурацию (см. фазу деплоя 20).
 *   - Поддерживаемые локали `ru | kk | en` (Req 12.1) — fallback на `ru`
 *     (Req 12.13). Тип `Locale` приходит из `@hotel-pms/shared` (та же
 *     `localeSchema`, что используется в `register-tenant/validation.ts`).
 *
 * См. также `apps/web/src/lib/rbac.ts` (`FALLBACK_LOCALE = "ru"`) — мы
 * сознательно не реэкспортируем здесь, чтобы не вводить циклов; значение
 * совпадает по построению.
 */

import { type Locale } from "@hotel-pms/shared";

/** Имя cookie с локалью (совместимо с next-intl, design.md §16.3). */
export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

/** Имя cookie с темой оформления. */
export const THEME_COOKIE_NAME = "pms_theme";

/** Время жизни cookie (1 год в секундах). Совпадает с примером design.md §16.3. */
export const PREFERENCE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Поддерживаемые темы оформления (Req 14.2). `null` означает «по системе». */
export const SUPPORTED_THEMES = ["light", "dark"] as const;
export type Theme = (typeof SUPPORTED_THEMES)[number];

/** Поддерживаемые локали (Req 12.1). */
export const SUPPORTED_LOCALES = [
  "ru",
  "kk",
  "en",
] as const satisfies readonly Locale[];

/** Резервная локаль (Req 12.5, 12.6, 12.13). */
export const FALLBACK_LOCALE: Locale = "ru";

/** Type guard для значения локали. */
export function isSupportedLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" &&
    (SUPPORTED_LOCALES as readonly string[]).includes(value)
  );
}

/** Type guard для значения темы. */
export function isSupportedTheme(value: unknown): value is Theme {
  return (
    typeof value === "string" &&
    (SUPPORTED_THEMES as readonly string[]).includes(value)
  );
}

/**
 * Парсит сырое значение cookie локали. Любое невалидное значение
 * (включая `undefined`/`null`) откатывается в `FALLBACK_LOCALE`.
 *
 * Req 12.4 / 12.6: установка локали в значение, не входящее в
 * перечисление, отклоняется без изменения состояния. Здесь это означает:
 * cookie с мусорным значением (например, ручная подмена) при отрисовке
 * трактуется как «локаль не задана», и UI идёт на резерв `ru`. Сам cookie
 * мы НЕ переписываем тихо — это сделает следующий явный switch.
 */
export function parseLocaleCookie(raw: string | undefined | null): Locale {
  return isSupportedLocale(raw) ? raw : FALLBACK_LOCALE;
}

/**
 * Парсит сырое значение cookie темы. Возвращает `Theme` или `null`,
 * если cookie не задана или содержит мусор.
 *
 * `null` сигнализирует «следовать системе» (Req 14.4): SSR не выставляет
 * класс `.dark` на `<html>`, а клиентский bootstrap-скрипт перед первой
 * отрисовкой смотрит `prefers-color-scheme` и при необходимости добавляет
 * класс. Это закрывает FOUC для случая «пользователь ещё не выбрал тему,
 * ОС в тёмном режиме».
 */
export function parseThemeCookie(raw: string | undefined | null): Theme | null {
  return isSupportedTheme(raw) ? raw : null;
}
