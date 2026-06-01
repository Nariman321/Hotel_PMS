/**
 * Hotel PMS — validation, error keys, и резерв i18n для Server Actions
 * Guest (task 3.4).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: импортируется одинаково корректно из:
 *   - Server Actions (`actions.ts`, Node runtime, Prisma);
 *   - будущего UI (task 3.6, рендер ошибок под input'ами);
 *   - vitest-тестов в обычном Node-окружении.
 *
 * Покрываемые требования:
 *   - Req 7.1   — атрибуты Guest:
 *                 * `lastName`        — 1..100 символов;
 *                 * `firstName`       — 1..100 символов;
 *                 * `middleName`      — 0..100 символов (опц.);
 *                 * `dateOfBirth`     — корректная дата 1900-01-01..сегодня;
 *                 * `documentType`    — 1..32 символа (опц.);
 *                 * `documentNumber`  — 1..32 символа (опц.);
 *                 * `citizenship`     — 1..80 символов (опц.);
 *                 * `phone`           — E.164 `^\+[1-9]\d{6,14}$` (опц.);
 *                 * `email`           — RFC 5322, до 254 символов (опц.).
 *   - Req 7.3   — поиск/выбор Guest ограничен текущим тенантом (RLS,
 *                 task 3.5; здесь — FK на tenantId в схеме).
 *   - Req 7.4   — пустые `lastName`/`firstName` отклоняются с
 *                 локализованной ошибкой.
 *   - Req 7.5   — невалидная/будущая/<1900 дата рождения отклоняется.
 *   - Req 7.6   — email валидируется как RFC 5322, длина до 254.
 *   - Req 7.7   — невалидный email или невалидный телефон отклоняется.
 *   - Req 7.8   — RECEPTIONIST и HOTEL_OWNER могут редактировать Guest
 *                 (RBAC в `actions.ts`, не на уровне схемы).
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Семантика опциональных полей. Все поля кроме `lastName`/`firstName`
 * необязательны и хранятся как `NULL` в БД (см. `Guest` model в
 * `schema.prisma`: `middleName`, `dateOfBirth`, `documentType`,
 * `documentNumber`, `citizenship`, `phone`, `email` — все `String?`/
 * `DateTime?`). Пустую строку с фронта мы нормализуем к `undefined`,
 * чтобы запись `phone: ""` или `email: ""` не превратилась в пустую
 * строку в БД и не сломала уникальные индексы (на Guest их нет, но
 * это всё равно семантически корректнее: «не задано» ≠ «явно пустое»).
 *
 * Семантика «сегодня». Req 7.5 явно требует «текущий день в часовом
 * поясе тенанта». Эта схема — фабрика: вызывающий код (Server Action
 * или тест) подаёт `todayIso` (например, `formatInTimeZone(new Date(),
 * tenant.timezone, 'yyyy-MM-dd')`) и получает schema с уже встроенной
 * верхней границей `dateOfBirth`. Так схема остаётся чистой и
 * детерминированной (важно для unit-тестов и для будущего PBT в фазе
 * 18), а Server Action прозрачно подставляет TZ тенанта.
 *
 * Уникальность. Guest в schema.prisma НЕ имеет ни обычных, ни
 * партициальных unique-индексов (только обычные индексы по
 * `(tenantId, lastName, firstName)`, `(tenantId, phone)`,
 * `(tenantId, email)`). Это согласуется с реальной операционной
 * практикой: один и тот же гость может появиться повторно с
 * одинаковыми ФИО или контактами — например, если RECEPTIONIST не
 * нашёл существующую запись через поиск (task 3.5) и завёл нового
 * Guest. Дедупликация — отдельная задача (вне скоупа 3.4).
 * Соответственно, маппер `map-p2002.ts` для Guest не требуется.
 *
 * Локализация. Полноценный next-intl подключается отдельной задачей
 * 12.8; до этого момента держим резервную таблицу `GUEST_MESSAGES` —
 * ключи совпадают с теми, что попадут в `messages/{ru,kk,en}.json`.
 */

import { e164PhoneSchema, emailSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

// =========================================================================
// Constraints
// =========================================================================

/** Длины полей Guest по Req 7.1 (совпадают с `@db.VarChar(...)`). */
export const GUEST_NAME_MIN = 1;
export const GUEST_NAME_MAX = 100;

/** middleName — `0..100`: 0 означает «не задано». См. также Req 7.1. */
export const GUEST_MIDDLE_NAME_MAX = 100;

/** documentType / documentNumber — VarChar(32) в schema.prisma. */
export const GUEST_DOCUMENT_MIN = 1;
export const GUEST_DOCUMENT_MAX = 32;

/** citizenship — VarChar(80) в schema.prisma. */
export const GUEST_CITIZENSHIP_MIN = 1;
export const GUEST_CITIZENSHIP_MAX = 80;

/** Email длина до 254 символов (Req 7.6, RFC 5321 path-part limit). */
export const GUEST_EMAIL_MAX = 254;

/** Нижняя граница даты рождения (Req 7.5). */
export const GUEST_BIRTH_DATE_MIN_ISO = "1900-01-01" as const;

/**
 * Регулярное выражение ISO 8601 calendar-date (`YYYY-MM-DD`).
 * Конкретная валидность месяца/дня (например, `2026-02-30`) проверяется
 * отдельным `.refine` через round-trip Date.UTC.
 */
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Запрещённые символы в строковых полях: ASCII control chars (U+0000..
 * U+001F) и DEL (U+007F). Имена, документы, citizenship не должны
 * содержать управляющих символов — они невидимы и могут «спрятать»
 * вредоносный текст в визуально безобидной строке.
 *
 * Алфавит за пределами этого диапазона разрешён: кириллица, латиница,
 * пробелы, дефисы, апострофы, диакритики, иероглифы — всё это нужно
 * для реальных имён в Казахстане (русские, казахские, корейские,
 * уйгурские, китайские).
 */
export const NO_CONTROL_CHARS_REGEX = /^[^\u0000-\u001F\u007F]+$/u;

// =========================================================================
// Primitive zod schemas
// =========================================================================

/**
 * Имя/фамилия (`firstName`/`lastName`) — обязательное, 1..100 символов
 * после trim, без управляющих символов.
 */
export const guestNameSchema = z
  .string()
  .trim()
  .min(GUEST_NAME_MIN)
  .max(GUEST_NAME_MAX)
  .regex(NO_CONTROL_CHARS_REGEX);

/**
 * Helper: построить optional строковую схему со значением, нормализованным
 * к `undefined` для пустого ввода. Принимает `string | null | undefined`,
 * trim, пустую строку → `undefined`, иначе валидирует длину и алфавит.
 *
 * Используется для всех опциональных PII-полей Guest (middleName,
 * documentType, documentNumber, citizenship). Phone/email используют
 * собственные форматы и обёрнуты в `.optional()` отдельно.
 */
function optionalNonEmptyString(opts: {
  readonly minLength: number;
  readonly maxLength: number;
}) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") {
        return undefined;
      }
      const trimmed = v.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    })
    .pipe(
      z
        .string()
        .min(opts.minLength)
        .max(opts.maxLength)
        .regex(NO_CONTROL_CHARS_REGEX)
        .optional(),
    );
}

/** middleName — опциональное, до 100 символов (Req 7.1). */
export const guestMiddleNameSchema = optionalNonEmptyString({
  minLength: 1,
  maxLength: GUEST_MIDDLE_NAME_MAX,
});

/** documentType — опционально, 1..32 символа. */
export const guestDocumentTypeSchema = optionalNonEmptyString({
  minLength: GUEST_DOCUMENT_MIN,
  maxLength: GUEST_DOCUMENT_MAX,
});

/** documentNumber — опционально, 1..32 символа (Req 7.1). */
export const guestDocumentNumberSchema = optionalNonEmptyString({
  minLength: GUEST_DOCUMENT_MIN,
  maxLength: GUEST_DOCUMENT_MAX,
});

/** citizenship — опционально, 1..80 символов. */
export const guestCitizenshipSchema = optionalNonEmptyString({
  minLength: GUEST_CITIZENSHIP_MIN,
  maxLength: GUEST_CITIZENSHIP_MAX,
});

/**
 * Phone — опциональное, E.164 (`^\+[1-9]\d{6,14}$`, Req 7.1, 7.7).
 * Используем централизованный `e164PhoneSchema` из shared, чтобы
 * единственным источником правды по формату был один пакет.
 *
 * Empty string / null / undefined нормализуются в `undefined`. Никаких
 * автоматических корректировок (удаление пробелов, замена `00` на `+`)
 * не делаем — они могут изменить значение незаметно для пользователя
 * и противоречат принципу «локализованная ошибка вместо самовольной
 * нормализации» (Req 7.7).
 */
export const guestPhoneSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v !== "string") {
      return undefined;
    }
    return v.length === 0 ? undefined : v;
  })
  .pipe(e164PhoneSchema.optional());

/**
 * Email — опциональный, до 254 символов, RFC 5322 (Req 7.6, 7.7).
 * Zod's `.email()` реализует прагматический подмножество RFC 5322 —
 * это согласованный по всему репозиторию выбор (см. `emailSchema` в
 * `@hotel-pms/shared`, используемый и в `register-tenant`).
 *
 * Empty string → undefined.
 */
export const guestEmailSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v !== "string") {
      return undefined;
    }
    const trimmed = v.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .pipe(emailSchema.optional());

/**
 * Zod-схема ISO-даты (`YYYY-MM-DD`). Проверяет:
 *   - формат `YYYY-MM-DD`;
 *   - календарную валидность (`2026-02-30` отвергнуто, `2024-02-29` ок).
 *
 * Граничный диапазон 1900-01-01..сегодня применяется отдельно через
 * `.superRefine` на родительской схеме — там, где известно «сегодня в
 * часовом поясе тенанта» (см. `makeCreateGuestSchema`).
 */
export const guestBirthDateSchema = z
  .string()
  .regex(ISO_DATE_REGEX)
  .refine(
    (s) => {
      const [yStr, mStr, dStr] = s.split("-");
      const y = Number(yStr);
      const m = Number(mStr);
      const d = Number(dStr);
      if (m < 1 || m > 12 || d < 1 || d > 31) {
        return false;
      }
      const utc = Date.UTC(y, m - 1, d);
      const dt = new Date(utc);
      return (
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === m - 1 &&
        dt.getUTCDate() === d
      );
    },
    { message: "Date must be a valid Gregorian calendar date." },
  );

/**
 * Опциональный вариант `guestBirthDateSchema`: пустая строка/null/
 * undefined → undefined, иначе требует валидную ISO-дату.
 */
export const guestBirthDateOptionalSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v !== "string") {
      return undefined;
    }
    return v.length === 0 ? undefined : v;
  })
  .pipe(guestBirthDateSchema.optional());

/**
 * Преобразовать ISO-дату `YYYY-MM-DD` в `Date` в UTC midnight. Для
 * Postgres `@db.Date` важна только календарная дата, а не время —
 * UTC midnight выбран осознанно, чтобы исключить любые TZ-сдвиги.
 * Та же стратегия используется в `RatePlan` (см. task 3.3).
 */
export function isoDateToUtcDate(isoDate: string): Date {
  const [yStr, mStr, dStr] = isoDate.split("-");
  return new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
}

// =========================================================================
// Composite schemas — factory pattern (todayIso closure)
// =========================================================================

/**
 * Базовая форма Guest без id. Используется и для create, и для update.
 *
 * `dateOfBirth` валидируется в две стадии:
 *   1. на уровне primitive — формат + календарная валидность;
 *   2. на уровне composite (`.superRefine` ниже) — диапазон
 *      `[1900-01-01, todayIso]` с todayIso, переданным в фабрику.
 *
 * Все остальные опциональные поля валидируются полностью на primitive
 * уровне, поэтому на composite ничего не остаётся. Strict-режим
 * намеренно НЕ ставим: zod по умолчанию игнорирует unknown-поля, что
 * упрощает добавление новых input'ов в форме без необходимости
 * синхронно править схему.
 */
const guestBaseShape = z.object({
  lastName: guestNameSchema,
  firstName: guestNameSchema,
  middleName: guestMiddleNameSchema,
  dateOfBirth: guestBirthDateOptionalSchema,
  documentType: guestDocumentTypeSchema,
  documentNumber: guestDocumentNumberSchema,
  citizenship: guestCitizenshipSchema,
  phone: guestPhoneSchema,
  email: guestEmailSchema,
});

/**
 * Cross-field правило диапазона `dateOfBirth` (Req 7.5):
 *   - `dateOfBirth >= 1900-01-01`;
 *   - `dateOfBirth <= todayIso` (сегодня в часовом поясе тенанта).
 *
 * Лексикографическое сравнение `YYYY-MM-DD` строк корректно для
 * григорианских дат (4-значный год выровнен), поэтому Date-конвертация
 * не нужна.
 *
 * Issue прикрепляется к `["dateOfBirth"]` — UI отрисует ошибку под
 * полем «Дата рождения». В качестве маркера используем `params.kind =
 * "range"`, чтобы `fieldErrorsFromZod` мог отличить «формат невалиден»
 * (issue от primitive-схемы) от «вне диапазона» (этот issue).
 */
function applyBirthDateRangeConstraint(
  value: { dateOfBirth?: string },
  ctx: z.RefinementCtx,
  todayIso: string,
): void {
  const dob = value.dateOfBirth;
  if (!dob) {
    return;
  }
  if (dob < GUEST_BIRTH_DATE_MIN_ISO || dob > todayIso) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["dateOfBirth"],
      message: `dateOfBirth must be between ${GUEST_BIRTH_DATE_MIN_ISO} and today inclusive (Req 7.5).`,
      params: { kind: "range" },
    });
  }
}

/** Опции фабрики: «сегодня» в часовом поясе тенанта. */
export interface GuestSchemaContext {
  /** ISO-дата `YYYY-MM-DD` сегодняшнего дня в TZ тенанта. */
  readonly todayIso: string;
}

/**
 * Фабрика `createGuestSchema(opts)`. Возвращает zod-схему, готовую
 * валидировать вход формы создания Guest. Параметр `todayIso`
 * включается в замыкание `superRefine` для проверки верхней границы
 * `dateOfBirth` (Req 7.5).
 *
 * Тестируем фабрику с фиксированным `todayIso`, чтобы тесты были
 * детерминированы и не ломались по полуночи UTC.
 */
export function makeCreateGuestSchema(opts: GuestSchemaContext) {
  return guestBaseShape.superRefine((value, ctx) => {
    applyBirthDateRangeConstraint(value, ctx, opts.todayIso);
  });
}
export type CreateGuestInput = z.infer<
  ReturnType<typeof makeCreateGuestSchema>
>;

/**
 * Фабрика `updateGuestSchema(opts)`. Те же бизнес-правила, плюс
 * обязательный `id` (UUID). Tenant-context приходит через RLS
 * (`withTenant`) и не валидируется на уровне формы.
 */
export function makeUpdateGuestSchema(opts: GuestSchemaContext) {
  return guestBaseShape
    .extend({ id: z.string().uuid() })
    .superRefine((value, ctx) => {
      applyBirthDateRangeConstraint(value, ctx, opts.todayIso);
    });
}
export type UpdateGuestInput = z.infer<
  ReturnType<typeof makeUpdateGuestSchema>
>;

// =========================================================================
// Field error mapping
// =========================================================================

/**
 * Поля формы Guest. Перечисление закрытое — `fieldErrorsFromZod`
 * игнорирует issues по любым другим путям, чтобы UI не получал ключи,
 * для которых нет input'а.
 */
export type GuestField =
  | "lastName"
  | "firstName"
  | "middleName"
  | "dateOfBirth"
  | "documentType"
  | "documentNumber"
  | "citizenship"
  | "phone"
  | "email";

/** Закрытый набор i18n-ключей ошибок Guest (Req 7.4–7.7, 12.13). */
export type GuestErrorKey =
  | "errors.guest.lastNameInvalid"
  | "errors.guest.firstNameInvalid"
  | "errors.guest.middleNameInvalid"
  | "errors.guest.dateOfBirthInvalid"
  | "errors.guest.dateOfBirthOutOfRange"
  | "errors.guest.documentTypeInvalid"
  | "errors.guest.documentNumberInvalid"
  | "errors.guest.citizenshipInvalid"
  | "errors.guest.phoneInvalid"
  | "errors.guest.emailInvalid"
  | "errors.guest.notFound"
  | "errors.guest.unknown";

export type GuestFieldErrors = Partial<Record<GuestField, GuestErrorKey>>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const GUEST_FALLBACK_LOCALE: Locale = "ru";

const GUEST_MESSAGES: Readonly<
  Record<GuestErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.guest.lastNameInvalid": {
    ru: `Введите фамилию от ${GUEST_NAME_MIN} до ${GUEST_NAME_MAX} символов без управляющих символов.`,
    kk: `Тегі ${GUEST_NAME_MIN}–${GUEST_NAME_MAX} таңба аралығында, басқару таңбаларынсыз болуы керек.`,
    en: `Enter a last name between ${GUEST_NAME_MIN} and ${GUEST_NAME_MAX} characters without control characters.`,
  },
  "errors.guest.firstNameInvalid": {
    ru: `Введите имя от ${GUEST_NAME_MIN} до ${GUEST_NAME_MAX} символов без управляющих символов.`,
    kk: `Аты ${GUEST_NAME_MIN}–${GUEST_NAME_MAX} таңба аралығында, басқару таңбаларынсыз болуы керек.`,
    en: `Enter a first name between ${GUEST_NAME_MIN} and ${GUEST_NAME_MAX} characters without control characters.`,
  },
  "errors.guest.middleNameInvalid": {
    ru: `Отчество должно содержать от 1 до ${GUEST_MIDDLE_NAME_MAX} символов без управляющих символов или быть пустым.`,
    kk: `Әкесінің аты 1–${GUEST_MIDDLE_NAME_MAX} таңба аралығында, басқару таңбаларынсыз немесе бос болуы керек.`,
    en: `Middle name must be 1–${GUEST_MIDDLE_NAME_MAX} characters without control characters, or empty.`,
  },
  "errors.guest.dateOfBirthInvalid": {
    ru: "Введите валидную календарную дату рождения в формате ГГГГ-ММ-ДД.",
    kk: "Туған күнді жарамды күнтізбелік күн ретінде ЖЖЖЖ-АА-КК пішімінде енгізіңіз.",
    en: "Enter a valid calendar date of birth in YYYY-MM-DD format.",
  },
  "errors.guest.dateOfBirthOutOfRange": {
    ru: `Дата рождения должна быть в диапазоне от ${GUEST_BIRTH_DATE_MIN_ISO} до сегодняшнего дня.`,
    kk: `Туған күн ${GUEST_BIRTH_DATE_MIN_ISO} мен бүгінгі күн аралығында болуы керек.`,
    en: `Date of birth must be between ${GUEST_BIRTH_DATE_MIN_ISO} and today inclusive.`,
  },
  "errors.guest.documentTypeInvalid": {
    ru: `Тип документа должен содержать от ${GUEST_DOCUMENT_MIN} до ${GUEST_DOCUMENT_MAX} символов без управляющих символов или быть пустым.`,
    kk: `Құжат түрі ${GUEST_DOCUMENT_MIN}–${GUEST_DOCUMENT_MAX} таңба аралығында, басқару таңбаларынсыз немесе бос болуы керек.`,
    en: `Document type must be ${GUEST_DOCUMENT_MIN}–${GUEST_DOCUMENT_MAX} characters without control characters, or empty.`,
  },
  "errors.guest.documentNumberInvalid": {
    ru: `Серия и номер документа должны содержать от ${GUEST_DOCUMENT_MIN} до ${GUEST_DOCUMENT_MAX} символов без управляющих символов или быть пустыми.`,
    kk: `Құжаттың сериясы мен нөмірі ${GUEST_DOCUMENT_MIN}–${GUEST_DOCUMENT_MAX} таңба аралығында, басқару таңбаларынсыз немесе бос болуы керек.`,
    en: `Document series and number must be ${GUEST_DOCUMENT_MIN}–${GUEST_DOCUMENT_MAX} characters without control characters, or empty.`,
  },
  "errors.guest.citizenshipInvalid": {
    ru: `Гражданство должно содержать от ${GUEST_CITIZENSHIP_MIN} до ${GUEST_CITIZENSHIP_MAX} символов без управляющих символов или быть пустым.`,
    kk: `Азаматтық ${GUEST_CITIZENSHIP_MIN}–${GUEST_CITIZENSHIP_MAX} таңба аралығында, басқару таңбаларынсыз немесе бос болуы керек.`,
    en: `Citizenship must be ${GUEST_CITIZENSHIP_MIN}–${GUEST_CITIZENSHIP_MAX} characters without control characters, or empty.`,
  },
  "errors.guest.phoneInvalid": {
    ru: "Введите телефон в формате E.164 — `+` и от 7 до 15 цифр, первая цифра не ноль (например, `+77001234567`).",
    kk: "Телефонды E.164 пішімінде енгізіңіз — `+` және 7–15 сан, бірінші саны нөл емес (мысалы, `+77001234567`).",
    en: "Enter a phone in E.164 format — `+` followed by 7–15 digits, first digit non-zero (for example, `+77001234567`).",
  },
  "errors.guest.emailInvalid": {
    ru: `Введите корректный адрес электронной почты длиной до ${GUEST_EMAIL_MAX} символов.`,
    kk: `${GUEST_EMAIL_MAX} таңбадан аспайтын жарамды электрондық пошта мекенжайын енгізіңіз.`,
    en: `Enter a valid email address up to ${GUEST_EMAIL_MAX} characters.`,
  },
  "errors.guest.notFound": {
    ru: "Гость не найден или уже удалён.",
    kk: "Қонақ табылмады немесе жойылған.",
    en: "Guest not found or already deleted.",
  },
  "errors.guest.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки Guest. Неизвестный ключ или язык падают в
 * резерв на ru (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function localizeGuestError(
  key: GuestErrorKey,
  locale: Locale = GUEST_FALLBACK_LOCALE,
): string {
  const entry = GUEST_MESSAGES[key];
  if (!entry) {
    return GUEST_MESSAGES["errors.guest.unknown"][GUEST_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[GUEST_FALLBACK_LOCALE];
}

/**
 * Сопоставление путей zod-issue → пар (`field`, `key`).
 *
 * Особый случай — `dateOfBirth`:
 *   - `params.kind === "range"` → `dateOfBirthOutOfRange` (вне 1900..сегодня);
 *   - всё остальное на этом пути → `dateOfBirthInvalid` (формат / дата
 *     не существует).
 *
 * Любой нераспознанный путь молча игнорируется, чтобы UI не показывал
 * ошибки по полям, которых на форме нет (`id` для update получает
 * form-level ошибку `notFound` в `actions.ts`).
 */
function pathToFieldAndKey(
  issue: z.ZodIssue,
): { field: GuestField; key: GuestErrorKey } | null {
  const head = issue.path[0];
  if (head === "lastName") {
    return { field: "lastName", key: "errors.guest.lastNameInvalid" };
  }
  if (head === "firstName") {
    return { field: "firstName", key: "errors.guest.firstNameInvalid" };
  }
  if (head === "middleName") {
    return { field: "middleName", key: "errors.guest.middleNameInvalid" };
  }
  if (head === "dateOfBirth") {
    const params = (issue as { params?: { kind?: unknown } }).params;
    if (issue.code === z.ZodIssueCode.custom && params?.kind === "range") {
      return {
        field: "dateOfBirth",
        key: "errors.guest.dateOfBirthOutOfRange",
      };
    }
    return { field: "dateOfBirth", key: "errors.guest.dateOfBirthInvalid" };
  }
  if (head === "documentType") {
    return {
      field: "documentType",
      key: "errors.guest.documentTypeInvalid",
    };
  }
  if (head === "documentNumber") {
    return {
      field: "documentNumber",
      key: "errors.guest.documentNumberInvalid",
    };
  }
  if (head === "citizenship") {
    return { field: "citizenship", key: "errors.guest.citizenshipInvalid" };
  }
  if (head === "phone") {
    return { field: "phone", key: "errors.guest.phoneInvalid" };
  }
  if (head === "email") {
    return { field: "email", key: "errors.guest.emailInvalid" };
  }
  return null;
}

/**
 * Преобразует `ZodError` в `GuestFieldErrors`. Повторные issue по
 * одному полю схлопываются в одну запись (первый wins) — UI не должен
 * показывать несколько красных плашек под одним input'ом.
 */
export function fieldErrorsFromZod(error: z.ZodError): GuestFieldErrors {
  const errors: GuestFieldErrors = {};
  for (const issue of error.issues) {
    const mapped = pathToFieldAndKey(issue);
    if (!mapped) {
      continue;
    }
    if (errors[mapped.field] !== undefined) {
      continue;
    }
    errors[mapped.field] = mapped.key;
  }
  return errors;
}

// =========================================================================
// FormData adapters
// =========================================================================

/**
 * Сырой вход формы Guest. Все поля приходят как `unknown`, чтобы Zod
 * сам разобрал/отверг неподходящие типы и выдал понятный issue.
 */
export interface RawGuestInput {
  readonly id?: unknown;
  readonly lastName?: unknown;
  readonly firstName?: unknown;
  readonly middleName?: unknown;
  readonly dateOfBirth?: unknown;
  readonly documentType?: unknown;
  readonly documentNumber?: unknown;
  readonly citizenship?: unknown;
  readonly phone?: unknown;
  readonly email?: unknown;
}

/**
 * Приводит плоский input формы к форме, которую ожидает schema. Все
 * поля подаются как строки из FormData; никаких числовых преобразований
 * не нужно — длинные/пустые значения отвечают за себя сами через
 * primitive-схемы (`optional` поля нормализуют `""` → `undefined`).
 *
 * Trim здесь не делаем (это работа схемы), кроме самого факта чтения
 * значения как строки — schema сама применит `.trim()` для name-подобных
 * полей и оставит phone/email/dateOfBirth как есть (для phone trim
 * был бы опасен: `"+77001234567 "` после trim прошёл бы валидацию,
 * хотя пользователь, очевидно, ввёл лишний пробел).
 */
export function shapeGuestInput(raw: RawGuestInput): {
  lastName: unknown;
  firstName: unknown;
  middleName: unknown;
  dateOfBirth: unknown;
  documentType: unknown;
  documentNumber: unknown;
  citizenship: unknown;
  phone: unknown;
  email: unknown;
} {
  return {
    lastName: raw.lastName,
    firstName: raw.firstName,
    middleName: raw.middleName,
    dateOfBirth: raw.dateOfBirth,
    documentType: raw.documentType,
    documentNumber: raw.documentNumber,
    citizenship: raw.citizenship,
    phone: raw.phone,
    email: raw.email,
  };
}

/**
 * Извлекает значение поля из FormData и приводит к строке. Возвращает
 * `undefined`, если поле отсутствует (а не пустую строку), чтобы
 * схема могла различать «не задано» и «явно пустая строка».
 */
function fieldFromFormData(form: FormData, name: string): string | undefined {
  const raw = form.get(name);
  if (raw === null) {
    return undefined;
  }
  if (typeof raw === "string") {
    return raw;
  }
  // На форме могут быть File-инпуты; для Guest это нерелевантно.
  return undefined;
}

/** Парсит FormData в `RawGuestInput`. */
export function rawGuestFromFormData(form: FormData): RawGuestInput {
  return {
    id: fieldFromFormData(form, "id"),
    lastName: fieldFromFormData(form, "lastName"),
    firstName: fieldFromFormData(form, "firstName"),
    middleName: fieldFromFormData(form, "middleName"),
    dateOfBirth: fieldFromFormData(form, "dateOfBirth"),
    documentType: fieldFromFormData(form, "documentType"),
    documentNumber: fieldFromFormData(form, "documentNumber"),
    citizenship: fieldFromFormData(form, "citizenship"),
    phone: fieldFromFormData(form, "phone"),
    email: fieldFromFormData(form, "email"),
  };
}
