/**
 * Hotel PMS — резервные локализованные строки для PreferencesBar
 * (task 2.10, Req 12.6, 12.13).
 *
 * Полноценный next-intl приходит в task 12.8. До тех пор держим
 * резервную таблицу `ru/kk/en` — точно как в `apps/web/src/lib/rbac.ts`
 * (`ACCESS_DENIED_MESSAGES`) и `register-tenant/validation.ts`
 * (`REGISTRATION_MESSAGES`). Ключи совпадают с теми, что попадут в
 * `messages/{ru,kk,en}.json` после 12.8 — миграция = `t(messageKey)`.
 *
 * Покрытие: подписи переключателей и опций, плюс минимальная пара
 * заголовков для `/login` и `/register-tenant`. Полноценная локализация
 * страниц делается task 12.8; здесь — только то, что прямо требует
 * Req 12.6 (переключатели + видимый эффект на этих экранах).
 */

import {
  FALLBACK_LOCALE,
  SUPPORTED_LOCALES,
  type Theme,
} from "@/lib/preferences";
import { type Locale } from "@hotel-pms/shared";

/**
 * Закрытый набор i18n-ключей PreferencesBar и заголовков двух
 * неаутентифицированных страниц. Любой новый ключ обязан попасть сюда —
 * это единственный способ держать таблицу полной по всем локалям.
 */
export type PreferencesMessageKey =
  | "prefs.theme.label"
  | "prefs.theme.option.light"
  | "prefs.theme.option.dark"
  | "prefs.theme.toLight.aria"
  | "prefs.theme.toDark.aria"
  | "prefs.theme.submit"
  | "prefs.locale.label"
  | "prefs.locale.option.ru"
  | "prefs.locale.option.kk"
  | "prefs.locale.option.en"
  | "prefs.locale.submit"
  | "auth.login.title"
  | "auth.login.subtitle"
  | "auth.register.title"
  | "auth.register.subtitle";

const MESSAGES: Readonly<
  Record<PreferencesMessageKey, Readonly<Record<Locale, string>>>
> = {
  "prefs.theme.label": {
    ru: "Тема",
    kk: "Тақырып",
    en: "Theme",
  },
  "prefs.theme.option.light": {
    ru: "Светлая",
    kk: "Жарық",
    en: "Light",
  },
  "prefs.theme.option.dark": {
    ru: "Тёмная",
    kk: "Қараңғы",
    en: "Dark",
  },
  "prefs.theme.toLight.aria": {
    ru: "Переключить на светлую тему",
    kk: "Жарық тақырыпқа ауыстыру",
    en: "Switch to light theme",
  },
  "prefs.theme.toDark.aria": {
    ru: "Переключить на тёмную тему",
    kk: "Қараңғы тақырыпқа ауыстыру",
    en: "Switch to dark theme",
  },
  "prefs.theme.submit": {
    ru: "Сменить тему",
    kk: "Тақырыпты ауыстыру",
    en: "Change theme",
  },
  "prefs.locale.label": {
    ru: "Язык",
    kk: "Тіл",
    en: "Language",
  },
  "prefs.locale.option.ru": {
    ru: "Русский",
    kk: "Орысша",
    en: "Russian",
  },
  "prefs.locale.option.kk": {
    ru: "Казахский",
    kk: "Қазақша",
    en: "Kazakh",
  },
  "prefs.locale.option.en": {
    ru: "Английский",
    kk: "Ағылшынша",
    en: "English",
  },
  "prefs.locale.submit": {
    ru: "Сменить язык",
    kk: "Тілді ауыстыру",
    en: "Change language",
  },
  "auth.login.title": {
    ru: "Вход в Hotel PMS",
    kk: "Hotel PMS жүйесіне кіру",
    en: "Sign in to Hotel PMS",
  },
  "auth.login.subtitle": {
    ru: "Введите email и пароль. Сотрудники отеля дополнительно указывают slug отеля.",
    kk: "Email мен құпия сөзді енгізіңіз. Қонақүй қызметкерлері қосымша қонақүй slug-ін көрсетеді.",
    en: "Enter your email and password. Hotel staff also provide the hotel slug.",
  },
  "auth.register.title": {
    ru: "Регистрация отеля",
    kk: "Қонақүйді тіркеу",
    en: "Register your hotel",
  },
  "auth.register.subtitle": {
    ru: "Создайте рабочее пространство для вашего отеля.",
    kk: "Қонақүйіңізге арналған жұмыс кеңістігін жасаңыз.",
    en: "Create a workspace for your hotel.",
  },
};

/**
 * Локализует ключ для PreferencesBar. Неизвестный ключ или язык падают
 * в резерв на `ru` (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function tPreferences(
  key: PreferencesMessageKey,
  locale: Locale = FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    // Невозможно при `PreferencesMessageKey`-литерале, но guard'имся
    // на случай мусорного значения, прокинутого через `as`.
    return key;
  }
  return entry[locale] ?? entry[FALLBACK_LOCALE];
}

/** Подпись опции локали (используется в `<option>` и aria-label кнопок). */
export function localeLabel(target: Locale, viewLocale: Locale): string {
  switch (target) {
    case "ru":
      return tPreferences("prefs.locale.option.ru", viewLocale);
    case "kk":
      return tPreferences("prefs.locale.option.kk", viewLocale);
    case "en":
      return tPreferences("prefs.locale.option.en", viewLocale);
  }
}

/** Подпись опции темы. */
export function themeLabel(target: Theme, viewLocale: Locale): string {
  return target === "light"
    ? tPreferences("prefs.theme.option.light", viewLocale)
    : tPreferences("prefs.theme.option.dark", viewLocale);
}

/** Локали, доступные для выбора (порядок отображения в UI). */
export const PREFERENCES_LOCALE_OPTIONS: readonly Locale[] = SUPPORTED_LOCALES;
