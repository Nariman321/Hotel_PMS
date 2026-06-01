/**
 * Hotel PMS — validation, error keys, и резерв i18n для Server Actions
 * Rate_Plan (task 3.3).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: импортируется одинаково корректно из:
 *   - Server Actions (`actions.ts`, Node runtime, Prisma);
 *   - будущего UI (task 3.6, рендер ошибок под input'ами);
 *   - vitest-тестов в обычном Node-окружении.
 *
 * Покрываемые требования:
 *   - Req 8.1   — HOTEL_OWNER создаёт Rate_Plan с привязкой к Room_Type,
 *                 диапазоном дат и ценой в KZT в `[0.01, 999 999 999.99]`
 *                 с точностью до двух десятичных знаков.
 *   - Req 8.2   — диапазон `validFrom ≤ validTo`, длина ≤ 365 календарных
 *                 дней включительно. Нижняя граница — равенство дат
 *                 (1-дневный план), верхняя — `validTo - validFrom = 364`
 *                 дня (365 календарных дней с учётом включительности обеих
 *                 границ).
 *   - Req 8.3   — невалидный диапазон или цена → отклонение БЕЗ изменения
 *                 состояния, локализованная ошибка.
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Семантика дат. design.md и `schema.prisma` явно фиксируют, что
 * `validTo` — ВКЛЮЧИТЕЛЬНАЯ граница (`@db.Date // включительно`). Это
 * отличается от полуоткрытой семантики Reservation (`[checkIn, checkOut)`,
 * Req 5.3) — там нужен непересекающийся EXCLUDE-инвариант, здесь — нет:
 * Pricing_Service подбирает Rate_Plan по принадлежности Stay_Date к
 * `[validFrom, validTo]`. Поэтому равенство `validFrom = validTo` (план
 * на одну дату) валидно, и общее число дней в диапазоне равно
 * `daysBetween(validFrom, validTo) + 1`.
 *
 * Локализация. Полноценный next-intl подключается отдельной задачей 12.8;
 * до этого момента держим резервную таблицу `RATE_PLAN_MESSAGES` —
 * ключи совпадают с теми, что попадут в `messages/{ru,kk,en}.json`.
 */

import { positiveKztSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

// =========================================================================
// Constraints
// =========================================================================

/** Длина `RatePlan.name` (design.md §5: `@db.VarChar(120)`). */
export const RATE_PLAN_NAME_MIN = 1;
export const RATE_PLAN_NAME_MAX = 120;

/**
 * Максимальная длина диапазона действия Rate_Plan в днях (Req 8.2:
 * "длина диапазона не превышает 365 календарных дней").
 *
 * Так как `validTo` ВКЛЮЧИТЕЛЬНА, число дней в диапазоне равно
 * `(validTo - validFrom) + 1`. Соответственно `(validTo - validFrom)`
 * не должно превышать `364` дней.
 */
export const RATE_PLAN_RANGE_MAX_DAYS = 365;
export const RATE_PLAN_RANGE_MAX_DAY_DELTA = RATE_PLAN_RANGE_MAX_DAYS - 1; // 364

/**
 * Регулярное выражение ISO 8601 calendar-date (`YYYY-MM-DD`).
 * Допускает только 4-значный год, 2-значный месяц, 2-значный день.
 * Конкретная валидность месяца/дня (например, отвергнуть `2026-02-30`)
 * проверяется отдельным `.refine` через round-trip Date.UTC.
 */
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// =========================================================================
// Primitive zod schemas
// =========================================================================

/**
 * `RatePlan.name` — строка от 1 до 120 символов после trim. Любые
 * символы (включая кириллицу), кроме управляющих, допустимы — модель в
 * design.md не накладывает алфавитных ограничений на name. Управляющие
 * символы (U+0000..U+001F и U+007F) явно отрезаются: они не имеют
 * визуального представления и могут «спрятаться» в названии.
 */
export const ratePlanNameSchema = z
  .string()
  .trim()
  .min(RATE_PLAN_NAME_MIN)
  .max(RATE_PLAN_NAME_MAX)
  .regex(
    /^[^\u0000-\u001F\u007F]+$/u,
    "Name must not contain control characters.",
  );

/** Zod-схема `RatePlan.roomTypeId` — UUID, Req 8.1. */
export const ratePlanRoomTypeIdSchema = z.string().uuid();

/**
 * Zod-схема ISO-даты (`YYYY-MM-DD`). Дополнительно проверяет, что
 * указанная дата реально существует в григорианском календаре —
 * round-trip через `Date.UTC` отсеивает значения вроде `2026-02-30`.
 */
export const ratePlanDateSchema = z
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
 * Преобразовать ISO-дату `YYYY-MM-DD` в `Date` в UTC midnight. Для
 * Postgres `@db.Date` важна только календарная дата, а не время —
 * UTC midnight выбран осознанно, чтобы исключить любые TZ-сдвиги.
 */
export function isoDateToUtcDate(isoDate: string): Date {
  const [yStr, mStr, dStr] = isoDate.split("-");
  return new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
}

/**
 * Целое число дней между двумя ISO-датами. Возвращает разницу в
 * целых сутках (UTC), не зависит от часового пояса процесса.
 */
export function daysBetweenIsoDates(fromIso: string, toIso: string): number {
  const MS_PER_DAY = 86_400_000;
  const fromMs = isoDateToUtcDate(fromIso).getTime();
  const toMs = isoDateToUtcDate(toIso).getTime();
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

// =========================================================================
// Composite schemas
// =========================================================================

/**
 * Базовая форма Rate_Plan без id. Используется и для create, и для
 * update. Проверка Req 8.2 (`validFrom ≤ validTo`, длина ≤ 365 дней)
 * идёт в `.superRefine` так, чтобы issue.path указывал на `validTo` —
 * это поле, которое UI обычно правит последним при выборе диапазона.
 *
 * Цена парсится через `positiveKztSchema` из shared: формат
 * `\d{1,9}(?:\.\d{1,2})?` (Req 8.1: до 2 знаков), нижняя граница
 * `0.01`, верхняя `999 999 999.99`. На выходе — `Decimal` с двумя
 * знаками банковским округлением (Req 9.2 совместимость).
 *
 * Strict-режим намеренно НЕ ставим: zod по умолчанию игнорирует
 * unknown-поля, что упрощает добавление новых input'ов в форме без
 * необходимости синхронно править схему. Все известные поля
 * обязательны.
 */
const ratePlanBaseShape = z.object({
  name: ratePlanNameSchema,
  roomTypeId: ratePlanRoomTypeIdSchema,
  validFrom: ratePlanDateSchema,
  validTo: ratePlanDateSchema,
  pricePerNight: positiveKztSchema,
});

/**
 * Cross-field правило диапазона дат (Req 8.2):
 *   - `validFrom ≤ validTo` (равенство допустимо: план на одну дату);
 *   - `(validTo - validFrom) ≤ 364 дня` (= 365 календарных дней
 *      включая обе границы).
 *
 * Issue прикрепляется к `["validTo"]` — UI отрисует ошибку под
 * полем «Дата окончания», что соответствует ментальной модели
 * пользователя при выборе диапазона.
 */
function applyRangeConstraint(
  value: { validFrom: string; validTo: string },
  ctx: z.RefinementCtx,
): void {
  const delta = daysBetweenIsoDates(value.validFrom, value.validTo);
  if (delta < 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["validTo"],
      message: "validTo must be on or after validFrom (Req 8.2).",
      params: { kind: "range" },
    });
    return;
  }
  if (delta > RATE_PLAN_RANGE_MAX_DAY_DELTA) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["validTo"],
      message: `Rate_Plan range must not exceed ${RATE_PLAN_RANGE_MAX_DAYS} calendar days (Req 8.2).`,
      params: { kind: "range" },
    });
  }
}

export const createRatePlanSchema = ratePlanBaseShape.superRefine(
  (value, ctx) => {
    applyRangeConstraint(value, ctx);
  },
);
export type CreateRatePlanInput = z.infer<typeof createRatePlanSchema>;

export const updateRatePlanSchema = ratePlanBaseShape
  .extend({ id: z.string().uuid() })
  .superRefine((value, ctx) => {
    applyRangeConstraint(value, ctx);
  });
export type UpdateRatePlanInput = z.infer<typeof updateRatePlanSchema>;

// =========================================================================
// Field error mapping
// =========================================================================

/**
 * Поля формы Rate_Plan. Перечисление закрытое — `fieldErrorsFromZod`
 * игнорирует issues по любым другим путям, чтобы UI не получал ключи,
 * для которых нет input'а.
 */
export type RatePlanField =
  | "name"
  | "roomTypeId"
  | "validFrom"
  | "validTo"
  | "pricePerNight";

/** Закрытый набор i18n-ключей ошибок Rate_Plan (Req 8.3, 12.13). */
export type RatePlanErrorKey =
  | "errors.ratePlan.nameInvalid"
  | "errors.ratePlan.roomTypeInvalid"
  | "errors.ratePlan.roomTypeNotFound"
  | "errors.ratePlan.dateInvalid"
  | "errors.ratePlan.rangeInvalid"
  | "errors.ratePlan.priceInvalid"
  | "errors.ratePlan.priceOutOfRange"
  | "errors.ratePlan.notFound"
  | "errors.ratePlan.unknown";

export type RatePlanFieldErrors = Partial<
  Record<RatePlanField, RatePlanErrorKey>
>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const RATE_PLAN_FALLBACK_LOCALE: Locale = "ru";

const RATE_PLAN_MESSAGES: Readonly<
  Record<RatePlanErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.ratePlan.nameInvalid": {
    ru: `Введите название тарифа от ${RATE_PLAN_NAME_MIN} до ${RATE_PLAN_NAME_MAX} символов без управляющих символов.`,
    kk: `Тариф атауын басқару таңбаларынсыз ${RATE_PLAN_NAME_MIN}–${RATE_PLAN_NAME_MAX} таңба аралығында енгізіңіз.`,
    en: `Enter a rate plan name between ${RATE_PLAN_NAME_MIN} and ${RATE_PLAN_NAME_MAX} characters without control characters.`,
  },
  "errors.ratePlan.roomTypeInvalid": {
    ru: "Выберите категорию номера из списка.",
    kk: "Тізімнен бөлме санатын таңдаңыз.",
    en: "Choose a room type from the list.",
  },
  "errors.ratePlan.roomTypeNotFound": {
    ru: "Категория номера не найдена или удалена. Обновите список и выберите другую категорию.",
    kk: "Бөлме санаты табылмады немесе жойылған. Тізімді жаңартып, басқа санатты таңдаңыз.",
    en: "Room type not found or deleted. Refresh the list and choose another room type.",
  },
  "errors.ratePlan.dateInvalid": {
    ru: "Введите валидную календарную дату в формате ГГГГ-ММ-ДД.",
    kk: "Күнтізбелік күнді ЖЖЖЖ-АА-КК пішімінде енгізіңіз.",
    en: "Enter a valid calendar date in YYYY-MM-DD format.",
  },
  "errors.ratePlan.rangeInvalid": {
    ru: `Дата начала должна быть не позже даты окончания, а длина диапазона — не более ${RATE_PLAN_RANGE_MAX_DAYS} календарных дней.`,
    kk: `Басталу күні аяқталу күнінен кеш болмауы керек, ал диапазон ұзындығы ${RATE_PLAN_RANGE_MAX_DAYS} күнтізбелік күннен аспауы керек.`,
    en: `The start date must be on or before the end date, and the range must not exceed ${RATE_PLAN_RANGE_MAX_DAYS} calendar days.`,
  },
  "errors.ratePlan.priceInvalid": {
    ru: "Введите цену в формате `123` или `123.45` (целая часть до 9 цифр, до двух знаков после запятой, без разделителей тысяч).",
    kk: "Бағаны `123` немесе `123.45` пішімінде енгізіңіз (бүтін бөлік 9 саннан аспауы тиіс, ондық белгілеріне дейін, мыңдықсыз бөлгіш).",
    en: "Enter the price as `123` or `123.45` (up to 9 integer digits, up to 2 decimals, no thousands separator).",
  },
  "errors.ratePlan.priceOutOfRange": {
    ru: "Цена должна быть в диапазоне от 0.01 до 999 999 999.99 ₸ включительно.",
    kk: "Баға 0.01-ден 999 999 999.99 ₸-ге дейін болуы керек.",
    en: "Price must be between 0.01 and 999 999 999.99 ₸ inclusive.",
  },
  "errors.ratePlan.notFound": {
    ru: "Тариф не найден или уже удалён.",
    kk: "Тариф табылмады немесе жойылған.",
    en: "Rate plan not found or already deleted.",
  },
  "errors.ratePlan.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки Rate_Plan. Неизвестный ключ или язык падают
 * в резерв на ru (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function localizeRatePlanError(
  key: RatePlanErrorKey,
  locale: Locale = RATE_PLAN_FALLBACK_LOCALE,
): string {
  const entry = RATE_PLAN_MESSAGES[key];
  if (!entry) {
    return RATE_PLAN_MESSAGES["errors.ratePlan.unknown"][
      RATE_PLAN_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[RATE_PLAN_FALLBACK_LOCALE];
}

/**
 * Сопоставление путей zod-issue → пар (`field`, `key`).
 * Закрытый список:
 *   - `name`           → nameInvalid
 *   - `roomTypeId`     → roomTypeInvalid
 *   - `validFrom`      → dateInvalid
 *   - `validTo`        → dateInvalid (формат) ИЛИ rangeInvalid
 *                        (cross-field constraint, помеченный
 *                        `params.kind === "range"`)
 *   - `pricePerNight`  → priceInvalid (формат) ИЛИ priceOutOfRange
 *                        (refine на нижней/верхней границе KZT)
 *
 * Любой нераспознанный путь молча игнорируется, чтобы UI не показывал
 * ошибки по полям, которых на форме нет.
 */
function pathToFieldAndKey(
  issue: z.ZodIssue,
): { field: RatePlanField; key: RatePlanErrorKey } | null {
  const head = issue.path[0];
  if (head === "name") {
    return { field: "name", key: "errors.ratePlan.nameInvalid" };
  }
  if (head === "roomTypeId") {
    return { field: "roomTypeId", key: "errors.ratePlan.roomTypeInvalid" };
  }
  if (head === "validFrom") {
    return { field: "validFrom", key: "errors.ratePlan.dateInvalid" };
  }
  if (head === "validTo") {
    // Cross-field range constraint помечает issue `params.kind = "range"`.
    // Любой другой issue на validTo — невалидный формат даты.
    const params = (issue as { params?: { kind?: unknown } }).params;
    if (issue.code === z.ZodIssueCode.custom && params?.kind === "range") {
      return { field: "validTo", key: "errors.ratePlan.rangeInvalid" };
    }
    return { field: "validTo", key: "errors.ratePlan.dateInvalid" };
  }
  if (head === "pricePerNight") {
    // `positiveKztSchema` — это `kztAmountSchema.refine(...)`. Issue
    // codes:
    //   - invalid_type / invalid_string (regex format) → priceInvalid
    //   - custom (refine на KZT_MAX или KZT_MIN_POSITIVE) → priceOutOfRange
    if (issue.code === z.ZodIssueCode.custom) {
      return { field: "pricePerNight", key: "errors.ratePlan.priceOutOfRange" };
    }
    return { field: "pricePerNight", key: "errors.ratePlan.priceInvalid" };
  }
  return null;
}

/**
 * Преобразует `ZodError` в `RatePlanFieldErrors`. Повторные issue по
 * одному полю схлопываются в одну запись (первый wins) — UI не должен
 * показывать несколько красных плашек под одним input'ом.
 *
 * Приоритет: range constraint берёт верх над форматом даты, потому
 * что zod выполняет `.regex` ДО `.superRefine`, и при невалидной
 * `validFrom` superRefine не запустится. То есть при пустом
 * `validFrom` мы получим `dateInvalid`, при некорректном диапазоне
 * с валидными датами — `rangeInvalid`.
 */
export function fieldErrorsFromZod(error: z.ZodError): RatePlanFieldErrors {
  const errors: RatePlanFieldErrors = {};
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
 * Helper: распарсить FormData/JSON-вход в плоскую структуру, которая
 * подходит под `createRatePlanSchema`. Используется самим Server Action
 * перед `safeParse`. Тестируется отдельно.
 *
 * Принимаем как FormData (форма shadcn/ui), так и обычный объект
 * (для unit/integration тестов и программного вызова).
 */
export interface RawRatePlanInput {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly roomTypeId?: unknown;
  readonly validFrom?: unknown;
  readonly validTo?: unknown;
  readonly pricePerNight?: unknown;
}

/**
 * Приводит плоский input формы к форме, которую ожидает schema.
 * Все поля приходят строками из FormData; никаких числовых
 * преобразований здесь не нужно — `pricePerNight` остаётся строкой,
 * чтобы `kztAmountSchema` мог проверить regex и распарсить в Decimal
 * через `toKzt`.
 *
 * Trim делается ТОЛЬКО для `pricePerNight` (на случай случайных
 * пробелов в input'е). `name` обрезается уже внутри
 * `ratePlanNameSchema`. `validFrom`/`validTo` подаются «как есть» —
 * любые пробелы делают строку невалидной по `ISO_DATE_REGEX`, что
 * корректно мапится в `dateInvalid`.
 */
export function shapeRatePlanInput(raw: RawRatePlanInput): {
  name: unknown;
  roomTypeId: unknown;
  validFrom: unknown;
  validTo: unknown;
  pricePerNight: unknown;
} {
  let price: unknown = raw.pricePerNight;
  if (typeof price === "string") {
    price = price.trim();
  }
  return {
    name: raw.name,
    roomTypeId: raw.roomTypeId,
    validFrom: raw.validFrom,
    validTo: raw.validTo,
    pricePerNight: price,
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
  // На форме могут быть File-инпуты; для Rate_Plan это нерелевантно,
  // но для безопасности явно отсекаем.
  return undefined;
}

/** Парсит FormData в `RawRatePlanInput`. */
export function rawRatePlanFromFormData(form: FormData): RawRatePlanInput {
  return {
    id: fieldFromFormData(form, "id"),
    name: fieldFromFormData(form, "name"),
    roomTypeId: fieldFromFormData(form, "roomTypeId"),
    validFrom: fieldFromFormData(form, "validFrom"),
    validTo: fieldFromFormData(form, "validTo"),
    pricePerNight: fieldFromFormData(form, "pricePerNight"),
  };
}
