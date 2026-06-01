/**
 * Hotel PMS — валидация шага HOTEL_PROFILE Onboarding_Wizard (task 9.2,
 * Req 18.5, 18.6).
 *
 * Чистый модуль без runtime-зависимостей на Next.js/Prisma/NextAuth и
 * `server-only` — по образцу `register-tenant/validation.ts`. Его
 * одинаково импортируют:
 *   - Server Action `hotel-profile-actions.ts` (Node runtime, пишет в БД);
 *   - Client Component `hotel-profile-form.tsx` (рендерит ошибки);
 *   - vitest-тесты (`hotel-profile-validation.test.ts`).
 *
 * Принимаемые значения (Req 18.5):
 *   - `name`     — название отеля 2..120 символов (Req 11);
 *   - `timezone` — валидный IANA Time Zone, по умолчанию `Asia/Almaty`
 *                  (Req 12.11);
 *   - `defaultLocale` — `ru | kk | en`, по умолчанию `ru` (Req 12.1);
 *   - `currency` — `KZT`, не редактируется в v1 (read-only). Поле в форме
 *                  отключено; сервер игнорирует ввод и фиксирует `KZT`.
 *
 * Req 18.6: при нарушении ограничений шаг не завершается, состояние и
 * Setup_Progress не меняются, выводится локализованное сообщение.
 */

import {
  isValidIanaTimezone,
  localeSchema,
  type Locale,
} from "@hotel-pms/shared";
import { z } from "zod";

/** Длина названия отеля (Req 11.1, 18.5). */
export const HOTEL_NAME_MIN = 2;
export const HOTEL_NAME_MAX = 120;

/** Часовой пояс по умолчанию (Req 12.11). */
export const DEFAULT_TIMEZONE = "Asia/Almaty";

/** Локаль по умолчанию (Req 12.1, 18.5). */
export const DEFAULT_LOCALE: Locale = "ru";

/** Валюта тенанта — фиксированная в v1 (Req 18.5). */
export const TENANT_CURRENCY = "KZT";

/**
 * Курируемый список часовых поясов Казахстана (+ соседние, часто
 * встречающиеся у отелей рынка). Это значения для `<select>` шага;
 * сервер дополнительно валидирует ЛЮБОЙ ввод через `isValidIanaTimezone`,
 * поэтому список — только UX-подсказка, а не граница допустимого.
 */
export const KZ_TIMEZONES = [
  "Asia/Almaty", // UTC+5 — Алматы, Астана, восток и юг РК
  "Asia/Qostanay", // UTC+5 — Костанай
  "Asia/Aqtobe", // UTC+5 — Актобе
  "Asia/Qyzylorda", // UTC+5 — Кызылорда
  "Asia/Aqtau", // UTC+5 — Актау (Мангистау)
  "Asia/Atyrau", // UTC+5 — Атырау
  "Asia/Oral", // UTC+5 — Уральск (ЗКО)
] as const;

/**
 * Zod-схема шага HOTEL_PROFILE.
 *
 *   - `name.trim()` срезает крайние пробелы перед проверкой длины;
 *   - `timezone` проверяется на валидность по IANA через `refine`
 *     (Req 12.11–12.12); пустая строка → ошибка;
 *   - `defaultLocale` — closed-set `ru/kk/en` (Req 12.1);
 *   - `currency` сознательно НЕ принимаем как изменяемое: значение
 *     навязывается сервером (`TENANT_CURRENCY`). В схему его не включаем,
 *     чтобы клиентский ввод не мог его переопределить (Req 18.5).
 */
export const hotelProfileSchema = z.object({
  name: z.string().trim().min(HOTEL_NAME_MIN).max(HOTEL_NAME_MAX),
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine((tz) => isValidIanaTimezone(tz), {
      message: "Invalid IANA time zone.",
    }),
  defaultLocale: localeSchema,
});

export type HotelProfileInput = z.infer<typeof hotelProfileSchema>;

/** Поля формы шага HOTEL_PROFILE. */
export type HotelProfileField = "name" | "timezone" | "defaultLocale";

/** Закрытое перечисление i18n-ключей ошибок шага HOTEL_PROFILE. */
export type HotelProfileErrorKey =
  | "errors.onboarding.profile.nameInvalid"
  | "errors.onboarding.profile.timezoneInvalid"
  | "errors.onboarding.profile.localeInvalid"
  | "errors.onboarding.profile.unknown";

/** Сериализуемый набор ошибок по полям формы. */
export type HotelProfileFieldErrors = Partial<
  Record<HotelProfileField, HotelProfileErrorKey>
>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const PROFILE_FALLBACK_LOCALE: Locale = "ru";

const PROFILE_MESSAGES: Readonly<
  Record<HotelProfileErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.onboarding.profile.nameInvalid": {
    ru: `Название отеля должно содержать от ${HOTEL_NAME_MIN} до ${HOTEL_NAME_MAX} символов.`,
    kk: `Қонақүй атауы ${HOTEL_NAME_MIN}–${HOTEL_NAME_MAX} таңбадан тұруы керек.`,
    en: `Hotel name must contain between ${HOTEL_NAME_MIN} and ${HOTEL_NAME_MAX} characters.`,
  },
  "errors.onboarding.profile.timezoneInvalid": {
    ru: "Выберите корректный часовой пояс (по базе IANA).",
    kk: "Дұрыс уақыт белдеуін таңдаңыз (IANA дерекқоры бойынша).",
    en: "Select a valid IANA time zone.",
  },
  "errors.onboarding.profile.localeInvalid": {
    ru: "Выберите язык интерфейса: русский, казахский или английский.",
    kk: "Интерфейс тілін таңдаңыз: орыс, қазақ немесе ағылшын.",
    en: "Select an interface language: Russian, Kazakh or English.",
  },
  "errors.onboarding.profile.unknown": {
    ru: "Не удалось сохранить профиль отеля. Попробуйте позже.",
    kk: "Қонақүй профилін сақтау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not save the hotel profile. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки шага. Неизвестный ключ/язык падает в резерв
 * на `ru` (Req 12.13). Технические ключи наружу не отдаём.
 */
export function localizeHotelProfileError(
  key: HotelProfileErrorKey,
  locale: Locale = PROFILE_FALLBACK_LOCALE,
): string {
  const entry = PROFILE_MESSAGES[key];
  if (!entry) {
    return PROFILE_MESSAGES["errors.onboarding.profile.unknown"][
      PROFILE_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[PROFILE_FALLBACK_LOCALE];
}

function errorKeyForField(field: HotelProfileField): HotelProfileErrorKey {
  switch (field) {
    case "name":
      return "errors.onboarding.profile.nameInvalid";
    case "timezone":
      return "errors.onboarding.profile.timezoneInvalid";
    case "defaultLocale":
      return "errors.onboarding.profile.localeInvalid";
  }
}

/**
 * Преобразует ZodError из `hotelProfileSchema.safeParse` в
 * `HotelProfileFieldErrors`. Дублирующиеся issue по полю схлопываются в
 * первое сообщение; неизвестные поля игнорируются.
 */
export function fieldErrorsFromZod(error: z.ZodError): HotelProfileFieldErrors {
  const errors: HotelProfileFieldErrors = {};
  const allowed = new Set<HotelProfileField>([
    "name",
    "timezone",
    "defaultLocale",
  ]);

  for (const issue of error.issues) {
    const head = issue.path[0];
    if (typeof head !== "string" || !allowed.has(head as HotelProfileField)) {
      continue;
    }
    const field = head as HotelProfileField;
    if (errors[field] !== undefined) {
      continue;
    }
    errors[field] = errorKeyForField(field);
  }
  return errors;
}

/** Извлекает сырые значения формы HOTEL_PROFILE из FormData. */
export function rawHotelProfileFromFormData(formData: FormData): {
  name: unknown;
  timezone: unknown;
  defaultLocale: unknown;
} {
  return {
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    defaultLocale: formData.get("defaultLocale"),
  };
}
