/**
 * Hotel PMS — валидация, нормализация и сборка Prisma-аргументов для
 * поиска Guest (task 3.5, _Requirements: 7.2, 7.3_).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`. Тип `Prisma` импортируется ТОЛЬКО как тип
 * (`import type`), поэтому на этапе сборки он стирается и не тянет за
 * собой PrismaClient — модуль остаётся импортируемым из vitest в
 * обычном Node-окружении и из будущего UI (task 3.6).
 *
 * Зачем отдельный файл (а не дополнение `validation.ts`). `validation.ts`
 * отвечает за create/update формы Guest (Req 7.1, 7.4–7.7); семантика
 * поиска (токенизация ФИО, нормализация телефона, пагинация) — другая
 * ответственность. Держим их раздельно, чтобы каждый модуль оставался
 * связным и тестировался независимо.
 *
 * Покрываемые требования:
 *   - Req 7.2   — выбор существующего Guest текущего тенанта по ФИО или
 *                 номеру телефона. Поиск матчит lastName/firstName/
 *                 middleName (ФИО) И/ИЛИ phone.
 *   - Req 7.3   — поиск ограничен текущим тенантом. На уровне Prisma-
 *                 where всегда присутствует `tenantId` (defense in depth
 *                 поверх RLS из `withTenant`).
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Anonymized гости. Guest с `isAnonymized = true` (Req 21.3) исключаются
 * из результатов поиска: их PII обнулена (phone/email = NULL), выбирать
 * такого гостя для нового Reservation бессмысленно. Исключение задаётся
 * явно в `buildGuestSearchArgs` (`isAnonymized: false`) и проверяется
 * тестом — чтобы при будущей реализации фазы 21 поведение не «уплыло».
 */

import type { Locale } from "@hotel-pms/shared";
// Только тип — стирается при сборке, runtime-зависимости на Prisma нет.
import type { Prisma } from "@hotel-pms/db";

// =========================================================================
// Constraints
// =========================================================================

/** Минимальная длина поискового запроса после trim (Req 7.2). */
export const GUEST_SEARCH_QUERY_MIN = 1;

/**
 * Максимальная длина поискового запроса. 100 = длина одного поля ФИО
 * (`@db.VarChar(100)`); запрос длиннее заведомо ничего не найдёт и,
 * скорее всего, является мусором/атакой — отвергаем до запроса в БД.
 */
export const GUEST_SEARCH_QUERY_MAX = 100;

/** Пагинация: страница 1-based, размер страницы по умолчанию/мин/макс. */
export const GUEST_SEARCH_PAGE_DEFAULT = 1;
export const GUEST_SEARCH_PAGE_SIZE_DEFAULT = 20;
export const GUEST_SEARCH_PAGE_SIZE_MIN = 1;
export const GUEST_SEARCH_PAGE_SIZE_MAX = 50;

/**
 * Минимум цифр в запросе, чтобы добавить телефонную ветку поиска.
 * Одна случайная цифра в имени («Иван 1») не должна включать матч по
 * телефону; от 2 цифр уже осмысленно искать фрагмент номера.
 */
export const GUEST_SEARCH_PHONE_MIN_DIGITS = 2;

// =========================================================================
// Error keys + i18n fallback table
// =========================================================================

/** Закрытый набор i18n-ключей ошибок поиска Guest (Req 7.2, 12.13). */
export type GuestSearchErrorKey =
  | "errors.guestSearch.queryTooShort"
  | "errors.guestSearch.queryTooLong"
  | "errors.guestSearch.unknown";

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const GUEST_SEARCH_FALLBACK_LOCALE: Locale = "ru";

const GUEST_SEARCH_MESSAGES: Readonly<
  Record<GuestSearchErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.guestSearch.queryTooShort": {
    ru: `Введите минимум ${GUEST_SEARCH_QUERY_MIN} символ для поиска по ФИО или телефону.`,
    kk: `Аты-жөні немесе телефон бойынша іздеу үшін кемінде ${GUEST_SEARCH_QUERY_MIN} таңба енгізіңіз.`,
    en: `Enter at least ${GUEST_SEARCH_QUERY_MIN} character to search by name or phone.`,
  },
  "errors.guestSearch.queryTooLong": {
    ru: `Поисковый запрос не должен превышать ${GUEST_SEARCH_QUERY_MAX} символов.`,
    kk: `Іздеу сұрауы ${GUEST_SEARCH_QUERY_MAX} таңбадан аспауы керек.`,
    en: `The search query must not exceed ${GUEST_SEARCH_QUERY_MAX} characters.`,
  },
  "errors.guestSearch.unknown": {
    ru: "Не удалось выполнить поиск. Попробуйте позже.",
    kk: "Іздеуді орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not perform the search. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки поиска Guest. Неизвестный ключ или язык падают
 * в резерв на ru (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function localizeGuestSearchError(
  key: GuestSearchErrorKey,
  locale: Locale = GUEST_SEARCH_FALLBACK_LOCALE,
): string {
  const entry = GUEST_SEARCH_MESSAGES[key];
  if (!entry) {
    return GUEST_SEARCH_MESSAGES["errors.guestSearch.unknown"][
      GUEST_SEARCH_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[GUEST_SEARCH_FALLBACK_LOCALE];
}

// =========================================================================
// Normalization helpers
// =========================================================================

/**
 * Разбивает запрос на токены ФИО по пробельным символам. Пустые токены
 * отбрасываются. «Иванов  Иван » → `["Иванов", "Иван"]`.
 *
 * Многословный запрос трактуется как ФИО: каждый токен обязан совпасть
 * где-то среди полей имени (AND по токенам), что даёт естественный
 * поиск «Фамилия Имя».
 */
export function tokenizeName(query: string): string[] {
  return query
    .trim()
    .split(/\s+/u)
    .filter((t) => t.length > 0);
}

/**
 * Извлекает только цифры из запроса. Телефон в БД хранится в E.164
 * (`+77001234567`), поэтому для подстрочного поиска сравниваем цифры:
 * «+7 700 123» → `"7700123"` → `phone contains "7700123"`. Ведущий `+`
 * и разделители (пробелы, дефисы, скобки) отбрасываются.
 */
export function extractPhoneDigits(query: string): string {
  return query.replace(/\D+/gu, "");
}

/**
 * Запрос «телефоноподобен», если в нём достаточно цифр
 * (`GUEST_SEARCH_PHONE_MIN_DIGITS`). Используется, чтобы решить, нужна
 * ли телефонная ветка в `OR`.
 */
export function isPhoneLikeQuery(query: string): boolean {
  return extractPhoneDigits(query).length >= GUEST_SEARCH_PHONE_MIN_DIGITS;
}

// =========================================================================
// Input parsing
// =========================================================================

/** Нормализованный вход поиска (после parse). */
export interface GuestSearchInput {
  /** Очищенный (trim) поисковый запрос, длиной 1..GUEST_SEARCH_QUERY_MAX. */
  readonly query: string;
  /** Номер страницы, 1-based, >= 1. */
  readonly page: number;
  /** Размер страницы в диапазоне [MIN, MAX]. */
  readonly pageSize: number;
}

/** Сырой вход (из FormData/URLSearchParams/объекта) — поля `unknown`. */
export interface RawGuestSearchInput {
  readonly query?: unknown;
  readonly page?: unknown;
  readonly pageSize?: unknown;
}

/** Дискриминированный результат parse. */
export type GuestSearchParseResult =
  | { readonly ok: true; readonly value: GuestSearchInput }
  | { readonly ok: false; readonly error: GuestSearchErrorKey };

/**
 * Приводит `unknown` к целому числу. `number` → trunc (если finite),
 * `string` → trim + Number + trunc, всё прочее (включая NaN/Infinity) →
 * `null`. Дробные значения усекаются (floor для положительных через
 * trunc), что для пагинации безопаснее, чем ошибка.
 */
function coerceInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") {
      return null;
    }
    const n = Number(trimmed);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }
  return null;
}

/** Зажимает число в диапазон [min, max]. */
function clamp(n: number, min: number, max: number): number {
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/**
 * Нормализует номер страницы: невалидное/отсутствующее → дефолт;
 * валидное зажимается снизу единицей (1-based). Сверху не ограничиваем —
 * за пределами данных просто вернётся пустая страница.
 */
export function normalizePage(value: unknown): number {
  const n = coerceInt(value);
  if (n === null) {
    return GUEST_SEARCH_PAGE_DEFAULT;
  }
  return n < GUEST_SEARCH_PAGE_DEFAULT ? GUEST_SEARCH_PAGE_DEFAULT : n;
}

/**
 * Нормализует размер страницы: невалидное/отсутствующее → дефолт;
 * валидное зажимается в [MIN, MAX], чтобы клиент не мог запросить
 * гигантскую выборку (защита от DoS на пагинации).
 */
export function normalizePageSize(value: unknown): number {
  const n = coerceInt(value);
  if (n === null) {
    return GUEST_SEARCH_PAGE_SIZE_DEFAULT;
  }
  return clamp(n, GUEST_SEARCH_PAGE_SIZE_MIN, GUEST_SEARCH_PAGE_SIZE_MAX);
}

/**
 * Парсит и нормализует сырой вход поиска.
 *
 *   - `query` обязателен: не-строка или пустая после trim → `queryTooShort`;
 *     длиннее `GUEST_SEARCH_QUERY_MAX` → `queryTooLong`. Так мы не
 *     уходим в БД со сканированием всей таблицы по пустому запросу.
 *   - `page` / `pageSize` всегда нормализуются (clamp), не порождают
 *     ошибок — пагинация прощающая.
 */
export function parseGuestSearchInput(
  raw: RawGuestSearchInput,
): GuestSearchParseResult {
  const rawQuery = typeof raw.query === "string" ? raw.query.trim() : "";
  if (rawQuery.length < GUEST_SEARCH_QUERY_MIN) {
    return { ok: false, error: "errors.guestSearch.queryTooShort" };
  }
  if (rawQuery.length > GUEST_SEARCH_QUERY_MAX) {
    return { ok: false, error: "errors.guestSearch.queryTooLong" };
  }

  return {
    ok: true,
    value: {
      query: rawQuery,
      page: normalizePage(raw.page),
      pageSize: normalizePageSize(raw.pageSize),
    },
  };
}

// =========================================================================
// Prisma args builder (pure, fully unit-testable without Prisma runtime)
// =========================================================================

/** Готовые аргументы для `tx.guest.findMany` / `tx.guest.count`. */
export interface GuestSearchArgs {
  readonly where: Prisma.GuestWhereInput;
  readonly skip: number;
  readonly take: number;
  readonly orderBy: Prisma.GuestOrderByWithRelationInput[];
}

/** Вход для сборки аргументов: нормализованный поиск + tenant scope. */
export interface GuestSearchArgsInput extends GuestSearchInput {
  /** UUID текущего тенанта (Req 7.3, defense in depth поверх RLS). */
  readonly tenantId: string;
}

/**
 * Собирает Prisma-аргументы поиска Guest. Чистая функция — НЕ обращается
 * к БД, поэтому семантику `where`/пагинации можно покрыть unit-тестами
 * детерминированно.
 *
 * Структура `where`:
 *   tenantId = <текущий>            // Req 7.3 (поверх RLS)
 *   AND isAnonymized = false        // Req 21.3: анонимизированных не показываем
 *   AND ( <name-match> OR <phone-match> )
 *
 * name-match: для КАЖДОГО токена ФИО — `OR` по lastName/firstName/
 * middleName (`contains`, insensitive); токены объединяются через `AND`
 * (поиск «Фамилия Имя» требует совпадения каждого слова).
 *
 * phone-match: добавляется, только если запрос телефоноподобен
 * (`isPhoneLikeQuery`) — `phone contains <digits>`.
 */
export function buildGuestSearchArgs(
  input: GuestSearchArgsInput,
): GuestSearchArgs {
  const tokens = tokenizeName(input.query);
  const orClauses: Prisma.GuestWhereInput[] = [];

  if (tokens.length > 0) {
    const tokenClauses: Prisma.GuestWhereInput[] = tokens.map((token) => ({
      OR: [
        { lastName: { contains: token, mode: "insensitive" } },
        { firstName: { contains: token, mode: "insensitive" } },
        { middleName: { contains: token, mode: "insensitive" } },
      ],
    }));
    // Один токен — без лишней обёртки AND; несколько — AND по токенам.
    orClauses.push(
      tokenClauses.length === 1 ? tokenClauses[0]! : { AND: tokenClauses },
    );
  }

  if (isPhoneLikeQuery(input.query)) {
    orClauses.push({
      phone: { contains: extractPhoneDigits(input.query) },
    });
  }

  const where: Prisma.GuestWhereInput = {
    tenantId: input.tenantId,
    isAnonymized: false,
    // orClauses всегда непустой: parse гарантирует query.length >= 1,
    // значит как минимум один токен ФИО присутствует.
    OR: orClauses,
  };

  return {
    where,
    skip: (input.page - 1) * input.pageSize,
    take: input.pageSize,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
  };
}

/**
 * Число страниц для `total` записей при заданном `pageSize`.
 * `total = 0` → `0` страниц.
 */
export function pageCountFor(total: number, pageSize: number): number {
  if (total <= 0 || pageSize <= 0) {
    return 0;
  }
  return Math.ceil(total / pageSize);
}
