/**
 * Hotel PMS — `/register-tenant` validation, error keys, и резерв i18n
 * (task 2.8).
 *
 * Чистый модуль без runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: по этой причине его одинаково корректно импортируют:
 *   - Server Action `actions.ts` (Node runtime, делает Prisma-запросы);
 *   - Client Component `register-tenant-form.tsx` (рендерит ошибки);
 *   - vitest-тесты (`validation.test.ts`) в обычном Node-окружении.
 *
 * Покрываемые требования:
 *   - Req 1.5  — Hotel_Slug формат (`hotelSlugSchema` из `@hotel-pms/shared`).
 *   - Req 1.6  — невалидный slug → отказ с локализованным сообщением.
 *   - Req 11.1 — поля регистрации: hotelName 2..120, slug 3..40,
 *                ownerEmail ≤254 (RFC 5322), ownerPassword 8..128.
 *   - Req 11.3 — дубликат slug/email → отказ с локализованным сообщением.
 *   - Req 12.13 — резерв на `ru` для отсутствующих переводов.
 *
 * Локализация. Полноценный next-intl подключается отдельной задачей 12.8,
 * поэтому здесь, по образцу `apps/web/src/lib/rbac.ts`, держим резервную
 * таблицу сообщений `ru/kk/en`. UI после 12.8 переключится на `t(key)`,
 * до тех пор рендерит через `localizeRegistrationError`.
 */

import { emailSchema, hotelSlugSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/** Длина названия отеля (Req 11.1). */
export const HOTEL_NAME_MIN = 2;
export const HOTEL_NAME_MAX = 120;

/** Длина пароля владельца (Req 11.1, Req 2.1). */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/**
 * Zod-схема входа Server Action `registerTenantAction`. Состав полей —
 * минимально необходимый по Req 11.1 (4 поля). Дополнительные атрибуты
 * Tenant (`defaultLocale`, `timezone`, `currency`) применяются из
 * Prisma-схемных дефолтов (`ru` / `Asia/Almaty` / `KZT`) — пользователь
 * корректирует их на шаге `HOTEL_PROFILE` Onboarding_Wizard (task 9.2).
 *
 * Особенности преобразований:
 *   - `hotelName.trim()` срезает крайние пробелы перед проверкой длины;
 *   - `hotelSlug` НЕ нормализуется: верхний регистр и крайний `-`
 *     отклоняются регексом из `hotelSlugSchema` (Req 1.5) с явным
 *     локализованным сообщением, а не «тихо» приводятся к виду по
 *     умолчанию — это исключает сюрпризы вида «вы ввели X, а slug Y»;
 *   - `ownerEmail.trim().toLowerCase()` нормализуется до проверки
 *     уникальности (Req 11.3): хранение и сравнение email во всём
 *     приложении ведётся в нижнем регистре (см. `apps/web/src/lib/
 *     login-attempts.ts` и `auth.ts`).
 *   - `ownerPassword` не trim'им — пробелы в пароле допустимы.
 */
export const registerTenantSchema = z.object({
  hotelName: z.string().trim().min(HOTEL_NAME_MIN).max(HOTEL_NAME_MAX),
  hotelSlug: hotelSlugSchema,
  // Сначала нормализуем (trim + lowercase), потом гоняем через `emailSchema`
  // (RFC 5322 + ≤254). Если делать `.transform(...)` ПОСЛЕ `.email()`,
  // невидимые пробелы в `"  user@example.kz "` уронят валидацию ещё до
  // нормализации, и пользователь увидит «invalid email» из-за лишнего
  // пробела при копи-пасте. `.pipe()` решает эту последовательность
  // канонически: pre-process → schema. Итог: тип данных совпадает с
  // `Email` из shared (`z.infer<typeof emailSchema>`).
  ownerEmail: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .pipe(emailSchema),
  ownerPassword: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});

export type RegisterTenantInput = z.infer<typeof registerTenantSchema>;

/** Поля формы регистрации тенанта. */
export type RegisterTenantField =
  | "hotelName"
  | "hotelSlug"
  | "ownerEmail"
  | "ownerPassword";

/**
 * Закрытое перечисление i18n-ключей для ошибок формы регистрации.
 * Стабильно и трассируется на резервную таблицу `REGISTRATION_MESSAGES`.
 */
export type RegisterTenantErrorKey =
  | "errors.tenant.nameInvalid"
  | "errors.tenant.slugInvalid"
  | "errors.tenant.slugTaken"
  | "errors.tenant.emailInvalid"
  | "errors.tenant.emailTaken"
  | "errors.tenant.passwordInvalid"
  | "errors.tenant.unknown";

/**
 * Сериализуемый набор ошибок по полям формы. Server Action возвращает
 * этот объект клиенту через `useFormState`; UI рендерит сообщения через
 * `localizeRegistrationError`.
 */
export type RegisterTenantFieldErrors = Partial<
  Record<RegisterTenantField, RegisterTenantErrorKey>
>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const REGISTRATION_FALLBACK_LOCALE: Locale = "ru";

/**
 * Резервная таблица сообщений на `ru/kk/en`. Совпадает с ключами,
 * которые попадут в `messages/{ru,kk,en}.json` после задачи 12.8.
 *
 * `unknown` нужен на случай, когда бэкенд вернул код, для которого нет
 * детализированного сообщения (например, нежданный сбой Prisma): UI
 * покажет нейтральный «Не удалось завершить регистрацию» вместо raw key.
 */
const REGISTRATION_MESSAGES: Readonly<
  Record<RegisterTenantErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.tenant.nameInvalid": {
    ru: `Название отеля должно содержать от ${HOTEL_NAME_MIN} до ${HOTEL_NAME_MAX} символов.`,
    kk: `Қонақүй атауы ${HOTEL_NAME_MIN}–${HOTEL_NAME_MAX} таңбадан тұруы керек.`,
    en: `Hotel name must contain between ${HOTEL_NAME_MIN} and ${HOTEL_NAME_MAX} characters.`,
  },
  "errors.tenant.slugInvalid": {
    ru: "Slug отеля должен содержать 3–40 символов: только нижний регистр a–z, цифры 0–9 и дефис, без дефиса в начале и в конце.",
    kk: "Қонақүй slug-і 3–40 таңбадан тұруы керек: тек кіші латын әріптері a–z, 0–9 сандары және сызықша; басында және соңында сызықша болмауы керек.",
    en: "Hotel slug must contain 3–40 characters: lowercase a–z, digits 0–9 and '-', no leading or trailing '-'.",
  },
  "errors.tenant.slugTaken": {
    ru: "Этот slug уже занят другим отелем. Выберите другой.",
    kk: "Бұл slug басқа қонақүйде қолданылған. Басқасын таңдаңыз.",
    en: "This slug is already taken by another hotel. Please choose a different one.",
  },
  "errors.tenant.emailInvalid": {
    ru: "Введите корректный адрес электронной почты длиной до 254 символов.",
    kk: "254 таңбаға дейінгі дұрыс электрондық пошта мекенжайын енгізіңіз.",
    en: "Enter a valid email address up to 254 characters.",
  },
  "errors.tenant.emailTaken": {
    ru: "Этот адрес электронной почты уже зарегистрирован.",
    kk: "Бұл электрондық пошта мекенжайы тіркелген.",
    en: "This email address is already registered.",
  },
  "errors.tenant.passwordInvalid": {
    ru: `Пароль должен содержать от ${PASSWORD_MIN} до ${PASSWORD_MAX} символов.`,
    kk: `Құпия сөз ${PASSWORD_MIN}–${PASSWORD_MAX} таңбадан тұруы керек.`,
    en: `Password must contain between ${PASSWORD_MIN} and ${PASSWORD_MAX} characters.`,
  },
  "errors.tenant.unknown": {
    ru: "Не удалось завершить регистрацию. Попробуйте позже.",
    kk: "Тіркеуді аяқтау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete registration. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки регистрации. Неизвестный ключ или язык падает
 * в резерв на `ru` (Req 12.13). Сам ключ как «raw» наружу не отдаём,
 * чтобы пользователь не видел технические идентификаторы.
 */
export function localizeRegistrationError(
  key: RegisterTenantErrorKey,
  locale: Locale = REGISTRATION_FALLBACK_LOCALE,
): string {
  const entry = REGISTRATION_MESSAGES[key];
  if (!entry) {
    return REGISTRATION_MESSAGES["errors.tenant.unknown"][
      REGISTRATION_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[REGISTRATION_FALLBACK_LOCALE];
}

/**
 * Соответствие «поле формы → ключ ошибки валидации формата». Используется
 * `fieldErrorsFromZod` для преобразования zod-issues в локализуемые
 * ключи. Повторяющиеся issues по одному полю схлопываются в одну запись —
 * пользователь видит только первое сообщение для поля, чтобы не
 * заваливать форму несколькими красными плашками одновременно.
 */
function formatErrorKeyForField(
  field: RegisterTenantField,
): RegisterTenantErrorKey {
  switch (field) {
    case "hotelName":
      return "errors.tenant.nameInvalid";
    case "hotelSlug":
      return "errors.tenant.slugInvalid";
    case "ownerEmail":
      return "errors.tenant.emailInvalid";
    case "ownerPassword":
      return "errors.tenant.passwordInvalid";
  }
}

/**
 * Преобразует ZodError из `registerTenantSchema.safeParse` в
 * `RegisterTenantFieldErrors`. Любые issue с пустым `path` (на уровне
 * объекта) игнорируются — у нас нет cross-field валидаций. Поля,
 * которых нет в `RegisterTenantField`, тоже игнорируются: мы доверяем
 * только closed-set именам полей формы.
 */
export function fieldErrorsFromZod(
  error: z.ZodError,
): RegisterTenantFieldErrors {
  const errors: RegisterTenantFieldErrors = {};
  const allowedFields = new Set<RegisterTenantField>([
    "hotelName",
    "hotelSlug",
    "ownerEmail",
    "ownerPassword",
  ]);

  for (const issue of error.issues) {
    const head = issue.path[0];
    if (typeof head !== "string") {
      continue;
    }
    if (!allowedFields.has(head as RegisterTenantField)) {
      continue;
    }
    const field = head as RegisterTenantField;
    if (errors[field] !== undefined) {
      continue;
    }
    errors[field] = formatErrorKeyForField(field);
  }
  return errors;
}
