import { type Locale } from "@hotel-pms/shared";

import { type Theme } from "@/lib/preferences";

import { setLocaleAction, setThemeAction } from "./actions";
import {
  PREFERENCES_LOCALE_OPTIONS,
  localeLabel,
  themeLabel,
  tPreferences,
} from "./messages";

/**
 * Hotel PMS — PreferencesBar для неаутентифицированных экранов
 * (task 2.10, Req 12.6, 14.2).
 *
 * Server Component. Не требует client JS: обе формы отправляются
 * обычным POST'ом на Server Actions (`setLocaleAction`,
 * `setThemeAction`), которые пишут cookie и редиректят обратно.
 * Прогрессивное усиление — без JS UI работает.
 *
 * Размещение: импортируется в `app/login/page.tsx` и
 * `app/register-tenant/page.tsx`. Полноценный shared
 * `app/(public)/layout.tsx` появляется в task 8.1 вместе с публичным
 * Booking_Engine; сейчас `(public)`-группы нет, а перенос
 * `/login` и `/register-tenant` в неё ради одного компонента — ненужная
 * перестройка, которая ломала бы существующие импорты `logout/page.tsx`
 * и тесты. Когда 8.1 создаст route group, PreferencesBar просто
 * переедет в её layout — публичный API компонента не меняется.
 *
 * Доступность (Req 14.10–14.12):
 *   - `<form>` с label-обвязкой через `htmlFor` ↔ `id`;
 *   - кнопки и select получают focus-ring через Tailwind утилиты
 *     (`focus:ring-2 focus:ring-blue-500`), цвет проходит 3:1 контраст
 *     на обоих фонах;
 *   - touch-target ≥44×44 (`min-h-[44px]` + `px-3`);
 *   - `aria-label` явно описывает действие переключения темы;
 *   - `aria-live="off"` не нужен — после отправки страница
 *     перерендеривается целиком серверным редиректом.
 *
 * SSR-видимость текущих значений: компонент принимает `currentLocale`
 * и `currentTheme` props (читаются на стороне страницы из cookie через
 * `cookies()`). Ничего не угадываем на клиенте, FOUC исключён.
 */
export interface PreferencesBarProps {
  /** Текущая локаль интерфейса (из cookie или резерв `ru`). */
  readonly currentLocale: Locale;
  /** Текущая тема: `'light' | 'dark'` если задана, `null` = «по системе». */
  readonly currentTheme: Theme | null;
  /**
   * Опциональный путь возврата после смены настройки. Если не задан —
   * Server Action возьмёт `Referer` (см. `actions.ts`). Используется
   * для случаев, когда страница хочет жёстко зафиксировать `returnTo`
   * (например, чтобы вернуться на `/login` с сохранением `?returnTo=`).
   */
  readonly returnTo?: string;
}

const FORM_CLASSES = "flex items-center gap-2";
const SELECT_CLASSES =
  "min-h-[44px] rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-900";
const BUTTON_CLASSES =
  "min-h-[44px] min-w-[44px] rounded border border-neutral-300 bg-white px-3 py-2 text-sm font-medium transition hover:bg-neutral-50 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:bg-neutral-800";

export function PreferencesBar({
  currentLocale,
  currentTheme,
  returnTo,
}: PreferencesBarProps): JSX.Element {
  // Целевая тема для toggle-кнопки. Если выбора ещё нет (currentTheme
  // === null), считаем текущим состоянием «light» и предлагаем
  // переключиться на «dark» — это совпадает с ожиданиями Req 14.4
  // (LIGHT — резерв, если системная настройка недоступна), а если
  // система в dark, клиентский bootstrap-скрипт уже добавил `.dark` на
  // <html>, и кнопка визуально выглядит «текущая тёмная».
  const nextTheme: Theme = currentTheme === "dark" ? "light" : "dark";
  const ariaKey =
    nextTheme === "light"
      ? "prefs.theme.toLight.aria"
      : "prefs.theme.toDark.aria";

  return (
    <div
      role="group"
      aria-label={tPreferences("prefs.theme.label", currentLocale)}
      className="flex flex-wrap items-center justify-end gap-3"
    >
      {/* === Locale switcher === */}
      <form action={setLocaleAction} className={FORM_CLASSES}>
        {returnTo ? (
          <input type="hidden" name="returnTo" value={returnTo} />
        ) : null}
        <label
          htmlFor="prefs-locale"
          className="text-xs font-medium text-neutral-700 dark:text-neutral-300"
        >
          {tPreferences("prefs.locale.label", currentLocale)}
        </label>
        <select
          id="prefs-locale"
          name="locale"
          defaultValue={currentLocale}
          aria-label={tPreferences("prefs.locale.label", currentLocale)}
          className={SELECT_CLASSES}
        >
          {PREFERENCES_LOCALE_OPTIONS.map((target) => (
            <option key={target} value={target}>
              {localeLabel(target, currentLocale)}
            </option>
          ))}
        </select>
        {/*
         * `<button type="submit">` без onClick: формы Server Actions
         * сабмитятся стандартным HTML-механизмом, JS не требуется.
         */}
        <button type="submit" className={BUTTON_CLASSES}>
          {tPreferences("prefs.locale.submit", currentLocale)}
        </button>
      </form>

      {/* === Theme toggle === */}
      <form action={setThemeAction} className={FORM_CLASSES}>
        {returnTo ? (
          <input type="hidden" name="returnTo" value={returnTo} />
        ) : null}
        <input type="hidden" name="theme" value={nextTheme} />
        <button
          type="submit"
          aria-label={tPreferences(ariaKey, currentLocale)}
          className={BUTTON_CLASSES}
        >
          {/* Видимая подпись отражает целевую тему (куда переключаемся). */}
          {themeLabel(nextTheme, currentLocale)}
        </button>
      </form>
    </div>
  );
}
