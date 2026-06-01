import { type Locale } from "@hotel-pms/shared";

/**
 * Hotel PMS — выбор локализованного имени с fallback на ru (task 3.6,
 * Req 3.4, 12.13).
 *
 * Переводы Room_Type хранятся построчно (`RoomTypeTranslation`). На
 * экране показываем имя на текущей локали интерфейса; если перевода нет —
 * откатываемся на ru (обязательный язык, Req 3.4), затем на любой
 * доступный, и только потом на запасную строку.
 */
export interface LocalizedTranslation {
  readonly locale: string;
  readonly name: string;
  readonly description: string | null;
}

/** Имя на нужной локали с цепочкой fallback ru → любой → `fallbackName`. */
export function pickLocalizedName(
  translations: readonly LocalizedTranslation[],
  locale: Locale,
  fallbackName: string,
): string {
  const byLocale = (l: string): string | undefined =>
    translations.find((t) => t.locale === l)?.name;

  return (
    byLocale(locale) ?? byLocale("ru") ?? translations[0]?.name ?? fallbackName
  );
}

/** Группирует переводы в `{ ru, kk, en }` для предзаполнения формы. */
export function translationsToMap(
  translations: readonly LocalizedTranslation[],
): {
  names: { ru?: string; kk?: string; en?: string };
  descriptions: { ru?: string; kk?: string; en?: string };
} {
  const names: { ru?: string; kk?: string; en?: string } = {};
  const descriptions: { ru?: string; kk?: string; en?: string } = {};
  for (const t of translations) {
    if (t.locale === "ru" || t.locale === "kk" || t.locale === "en") {
      names[t.locale] = t.name;
      if (t.description) {
        descriptions[t.locale] = t.description;
      }
    }
  }
  return { names, descriptions };
}
