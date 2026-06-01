/**
 * Hotel PMS — unit-тесты чистого модуля поиска Guest (task 3.5).
 *
 * Покрываем нормализацию ввода, токенизацию ФИО, нормализацию телефона,
 * пагинацию (clamp/границы), сборку Prisma-аргументов `where`/skip/take/
 * orderBy и резерв локализации. Сам Server Action с Prisma тестируется
 * интеграционно (фаза 18); здесь — только то, что выполняется без БД.
 *
 * Validates: Requirements 7.2, 7.3, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  buildGuestSearchArgs,
  extractPhoneDigits,
  GUEST_SEARCH_FALLBACK_LOCALE,
  GUEST_SEARCH_PAGE_DEFAULT,
  GUEST_SEARCH_PAGE_SIZE_DEFAULT,
  GUEST_SEARCH_PAGE_SIZE_MAX,
  GUEST_SEARCH_PAGE_SIZE_MIN,
  GUEST_SEARCH_PHONE_MIN_DIGITS,
  GUEST_SEARCH_QUERY_MAX,
  GUEST_SEARCH_QUERY_MIN,
  isPhoneLikeQuery,
  localizeGuestSearchError,
  normalizePage,
  normalizePageSize,
  pageCountFor,
  parseGuestSearchInput,
  tokenizeName,
  type GuestSearchErrorKey,
} from "./search-validation";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";

// =========================================================================
// tokenizeName
// =========================================================================

describe("tokenizeName — разбиение ФИО на токены (Req 7.2)", () => {
  it.each<[label: string, input: string, expected: string[]]>([
    ["single word", "Иванов", ["Иванов"]],
    ["two words", "Иванов Иван", ["Иванов", "Иван"]],
    [
      "three words (ФИО)",
      "Иванов Иван Иванович",
      ["Иванов", "Иван", "Иванович"],
    ],
    ["leading/trailing spaces", "  Иванов  ", ["Иванов"]],
    ["multiple inner spaces", "Иванов    Иван", ["Иванов", "Иван"]],
    [
      "tabs and newlines",
      "Иванов\tИван\nИванович",
      ["Иванов", "Иван", "Иванович"],
    ],
    ["latin", "Doe John", ["Doe", "John"]],
  ])("%s", (_label, input, expected) => {
    expect(tokenizeName(input)).toEqual(expected);
  });

  it("returns empty array for whitespace-only", () => {
    expect(tokenizeName("    ")).toEqual([]);
    expect(tokenizeName("")).toEqual([]);
  });
});

// =========================================================================
// extractPhoneDigits / isPhoneLikeQuery
// =========================================================================

describe("extractPhoneDigits — извлечение цифр телефона", () => {
  it.each<[label: string, input: string, expected: string]>([
    ["E.164", "+77001234567", "77001234567"],
    ["with spaces", "+7 700 123 45 67", "77001234567"],
    ["with dashes", "+7-700-123-45-67", "77001234567"],
    ["with parens", "+7 (700) 123-45-67", "77001234567"],
    ["only digits", "7700", "7700"],
    ["no digits", "Иванов", ""],
    ["mixed", "abc12de34", "1234"],
    ["empty", "", ""],
  ])("%s", (_label, input, expected) => {
    expect(extractPhoneDigits(input)).toBe(expected);
  });
});

describe("isPhoneLikeQuery — порог цифр (GUEST_SEARCH_PHONE_MIN_DIGITS)", () => {
  it(`treats >= ${GUEST_SEARCH_PHONE_MIN_DIGITS} digits as phone-like`, () => {
    expect(isPhoneLikeQuery("+77001234567")).toBe(true);
    expect(isPhoneLikeQuery("77")).toBe(true);
    expect(isPhoneLikeQuery("700 12")).toBe(true);
  });

  it(`treats < ${GUEST_SEARCH_PHONE_MIN_DIGITS} digits as NOT phone-like`, () => {
    expect(isPhoneLikeQuery("Иван1")).toBe(false);
    expect(isPhoneLikeQuery("Doe")).toBe(false);
    expect(isPhoneLikeQuery("")).toBe(false);
  });

  it("matches the exact threshold boundary", () => {
    const oneDigit = "X".repeat(1) + "5";
    const twoDigits = "55";
    expect(extractPhoneDigits(oneDigit).length).toBe(1);
    expect(isPhoneLikeQuery(oneDigit)).toBe(false);
    expect(extractPhoneDigits(twoDigits).length).toBe(2);
    expect(isPhoneLikeQuery(twoDigits)).toBe(
      GUEST_SEARCH_PHONE_MIN_DIGITS <= 2,
    );
  });
});

// =========================================================================
// normalizePage
// =========================================================================

describe("normalizePage — 1-based, clamp снизу (Req 7.2 пагинация)", () => {
  it.each<[label: string, input: unknown, expected: number]>([
    ["undefined → default", undefined, GUEST_SEARCH_PAGE_DEFAULT],
    ["null → default", null, GUEST_SEARCH_PAGE_DEFAULT],
    ["empty string → default", "", GUEST_SEARCH_PAGE_DEFAULT],
    ["non-numeric string → default", "abc", GUEST_SEARCH_PAGE_DEFAULT],
    ["NaN → default", NaN, GUEST_SEARCH_PAGE_DEFAULT],
    ["Infinity → default", Infinity, GUEST_SEARCH_PAGE_DEFAULT],
    ["zero → 1", 0, 1],
    ["negative → 1", -5, 1],
    ["one → 1", 1, 1],
    ["valid number", 7, 7],
    ["numeric string", "3", 3],
    ["float truncated", 3.9, 3],
    ["float string truncated", "3.9", 3],
    ["large", 100000, 100000],
  ])("%s", (_label, input, expected) => {
    expect(normalizePage(input)).toBe(expected);
  });
});

// =========================================================================
// normalizePageSize
// =========================================================================

describe("normalizePageSize — clamp в [MIN, MAX]", () => {
  it.each<[label: string, input: unknown, expected: number]>([
    ["undefined → default", undefined, GUEST_SEARCH_PAGE_SIZE_DEFAULT],
    ["null → default", null, GUEST_SEARCH_PAGE_SIZE_DEFAULT],
    ["empty string → default", "", GUEST_SEARCH_PAGE_SIZE_DEFAULT],
    ["non-numeric → default", "xyz", GUEST_SEARCH_PAGE_SIZE_DEFAULT],
    ["NaN → default", NaN, GUEST_SEARCH_PAGE_SIZE_DEFAULT],
    ["zero → MIN", 0, GUEST_SEARCH_PAGE_SIZE_MIN],
    ["negative → MIN", -10, GUEST_SEARCH_PAGE_SIZE_MIN],
    [
      "below MIN → MIN",
      GUEST_SEARCH_PAGE_SIZE_MIN - 1,
      GUEST_SEARCH_PAGE_SIZE_MIN,
    ],
    ["at MIN", GUEST_SEARCH_PAGE_SIZE_MIN, GUEST_SEARCH_PAGE_SIZE_MIN],
    ["at MAX", GUEST_SEARCH_PAGE_SIZE_MAX, GUEST_SEARCH_PAGE_SIZE_MAX],
    [
      "above MAX → MAX",
      GUEST_SEARCH_PAGE_SIZE_MAX + 1,
      GUEST_SEARCH_PAGE_SIZE_MAX,
    ],
    ["huge → MAX", 100000, GUEST_SEARCH_PAGE_SIZE_MAX],
    ["numeric string", "10", 10],
    ["float truncated", 10.7, 10],
  ])("%s", (_label, input, expected) => {
    expect(normalizePageSize(input)).toBe(expected);
  });

  it("keeps a mid-range valid value untouched", () => {
    const mid = Math.floor(
      (GUEST_SEARCH_PAGE_SIZE_MIN + GUEST_SEARCH_PAGE_SIZE_MAX) / 2,
    );
    expect(normalizePageSize(mid)).toBe(mid);
  });
});

// =========================================================================
// parseGuestSearchInput
// =========================================================================

describe("parseGuestSearchInput — валидация query (Req 7.2)", () => {
  it("accepts a minimal valid query", () => {
    const result = parseGuestSearchInput({ query: "И" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.query).toBe("И");
      expect(result.value.page).toBe(GUEST_SEARCH_PAGE_DEFAULT);
      expect(result.value.pageSize).toBe(GUEST_SEARCH_PAGE_SIZE_DEFAULT);
    }
  });

  it("trims the query before length checks", () => {
    const result = parseGuestSearchInput({ query: "  Иванов  " });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.query).toBe("Иванов");
    }
  });

  it.each<[label: string, query: unknown]>([
    ["empty string", ""],
    ["whitespace only", "    "],
    ["tab/newline only", "\t\n"],
    ["undefined", undefined],
    ["null", null],
    ["number (not a string)", 123],
    ["object", {}],
  ])("rejects %s with queryTooShort", (_label, query) => {
    const result = parseGuestSearchInput({ query });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("errors.guestSearch.queryTooShort");
    }
  });

  it("accepts query at the max length boundary", () => {
    const result = parseGuestSearchInput({
      query: "x".repeat(GUEST_SEARCH_QUERY_MAX),
    });
    expect(result.ok).toBe(true);
  });

  it("rejects query longer than max with queryTooLong", () => {
    const result = parseGuestSearchInput({
      query: "x".repeat(GUEST_SEARCH_QUERY_MAX + 1),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("errors.guestSearch.queryTooLong");
    }
  });

  it("normalizes page and pageSize alongside a valid query", () => {
    const result = parseGuestSearchInput({
      query: "Doe",
      page: -3,
      pageSize: 9999,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.page).toBe(1);
      expect(result.value.pageSize).toBe(GUEST_SEARCH_PAGE_SIZE_MAX);
    }
  });

  it("respects GUEST_SEARCH_QUERY_MIN constant", () => {
    expect(GUEST_SEARCH_QUERY_MIN).toBe(1);
  });
});

// =========================================================================
// buildGuestSearchArgs — tenant scoping (Req 7.3)
// =========================================================================

describe("buildGuestSearchArgs — tenant scoping & anonymized (Req 7.3, 21.3)", () => {
  it("always scopes by tenantId and excludes anonymized", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Иванов",
      page: 1,
      pageSize: 20,
    });
    expect(where.tenantId).toBe(TENANT_ID);
    expect(where.isAnonymized).toBe(false);
  });

  it("produces an OR array combining name match", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Иванов",
      page: 1,
      pageSize: 20,
    });
    expect(Array.isArray(where.OR)).toBe(true);
  });
});

// =========================================================================
// buildGuestSearchArgs — name OR clause shape
// =========================================================================

describe("buildGuestSearchArgs — name token clauses", () => {
  it("single token → one OR entry over last/first/middle (no AND wrapper)", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Иванов",
      page: 1,
      pageSize: 20,
    });
    const or = where.OR as Array<Record<string, unknown>>;
    // No phone branch for a non-phone single token.
    expect(or).toHaveLength(1);
    const nameClause = or[0] as { OR?: unknown[]; AND?: unknown[] };
    expect(Array.isArray(nameClause.OR)).toBe(true);
    expect(nameClause.AND).toBeUndefined();
    expect(nameClause.OR).toHaveLength(3); // last, first, middle
  });

  it("uses case-insensitive contains on each name field", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "ива",
      page: 1,
      pageSize: 20,
    });
    const or = where.OR as Array<{
      OR: Array<Record<string, { contains: string; mode?: string }>>;
    }>;
    const fields = or[0].OR;
    expect(fields).toContainEqual({
      lastName: { contains: "ива", mode: "insensitive" },
    });
    expect(fields).toContainEqual({
      firstName: { contains: "ива", mode: "insensitive" },
    });
    expect(fields).toContainEqual({
      middleName: { contains: "ива", mode: "insensitive" },
    });
  });

  it("multi token → AND across tokens (Фамилия Имя)", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Иванов Иван",
      page: 1,
      pageSize: 20,
    });
    const or = where.OR as Array<{ AND?: unknown[] }>;
    const nameClause = or[0];
    expect(Array.isArray(nameClause.AND)).toBe(true);
    expect(nameClause.AND).toHaveLength(2); // two tokens
  });
});

// =========================================================================
// buildGuestSearchArgs — phone branch
// =========================================================================

describe("buildGuestSearchArgs — phone branch (Req 7.2)", () => {
  it("adds a phone contains clause for phone-like queries", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "+7 700 123",
      page: 1,
      pageSize: 20,
    });
    const or = where.OR as Array<Record<string, unknown>>;
    const phoneClause = or.find((c) => "phone" in c) as
      | { phone: { contains: string } }
      | undefined;
    expect(phoneClause).toBeDefined();
    expect(phoneClause?.phone.contains).toBe("7700123");
  });

  it("does NOT add a phone clause for a pure name query", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Иванов",
      page: 1,
      pageSize: 20,
    });
    const or = where.OR as Array<Record<string, unknown>>;
    expect(or.some((c) => "phone" in c)).toBe(false);
  });

  it("includes BOTH name and phone branches for a digit-containing query", () => {
    const { where } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "77001234567",
      page: 1,
      pageSize: 20,
    });
    const or = where.OR as Array<Record<string, unknown>>;
    // name branch (token matches name fields) + phone branch
    expect(or.some((c) => "phone" in c)).toBe(true);
    expect(or.some((c) => "OR" in c || "AND" in c)).toBe(true);
  });
});

// =========================================================================
// buildGuestSearchArgs — pagination math
// =========================================================================

describe("buildGuestSearchArgs — skip/take/orderBy", () => {
  it.each<[page: number, pageSize: number, skip: number, take: number]>([
    [1, 20, 0, 20],
    [2, 20, 20, 20],
    [3, 10, 20, 10],
    [5, 50, 200, 50],
  ])("page=%i size=%i → skip=%i take=%i", (page, pageSize, skip, take) => {
    const args = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Doe",
      page,
      pageSize,
    });
    expect(args.skip).toBe(skip);
    expect(args.take).toBe(take);
  });

  it("orders deterministically by lastName, firstName, id", () => {
    const { orderBy } = buildGuestSearchArgs({
      tenantId: TENANT_ID,
      query: "Doe",
      page: 1,
      pageSize: 20,
    });
    expect(orderBy).toEqual([
      { lastName: "asc" },
      { firstName: "asc" },
      { id: "asc" },
    ]);
  });
});

// =========================================================================
// pageCountFor
// =========================================================================

describe("pageCountFor — число страниц", () => {
  it.each<[total: number, pageSize: number, expected: number]>([
    [0, 20, 0],
    [1, 20, 1],
    [20, 20, 1],
    [21, 20, 2],
    [40, 20, 2],
    [41, 20, 3],
    [100, 10, 10],
    [-5, 20, 0],
  ])("total=%i size=%i → %i pages", (total, pageSize, expected) => {
    expect(pageCountFor(total, pageSize)).toBe(expected);
  });

  it("returns 0 for a non-positive pageSize", () => {
    expect(pageCountFor(50, 0)).toBe(0);
  });
});

// =========================================================================
// localizeGuestSearchError — i18n fallback (Req 12.13)
// =========================================================================

describe("localizeGuestSearchError — fallback на ru (Req 12.13)", () => {
  const KEYS: GuestSearchErrorKey[] = [
    "errors.guestSearch.queryTooShort",
    "errors.guestSearch.queryTooLong",
    "errors.guestSearch.unknown",
  ];

  it("has ru/kk/en translations for every key", () => {
    for (const key of KEYS) {
      expect(localizeGuestSearchError(key, "ru").length).toBeGreaterThan(0);
      expect(localizeGuestSearchError(key, "kk").length).toBeGreaterThan(0);
      expect(localizeGuestSearchError(key, "en").length).toBeGreaterThan(0);
    }
  });

  it("defaults to ru when locale omitted", () => {
    expect(localizeGuestSearchError("errors.guestSearch.unknown")).toBe(
      localizeGuestSearchError("errors.guestSearch.unknown", "ru"),
    );
  });

  it("falls back to ru for an unknown locale", () => {
    const ru = localizeGuestSearchError(
      "errors.guestSearch.queryTooShort",
      "ru",
    );
    expect(
      // @ts-expect-error — намеренно невалидный locale для проверки fallback.
      localizeGuestSearchError("errors.guestSearch.queryTooShort", "de"),
    ).toBe(ru);
  });

  it("falls back to unknown(ru) for an unknown key", () => {
    const fallback = localizeGuestSearchError(
      "errors.guestSearch.unknown",
      "ru",
    );
    expect(
      // @ts-expect-error — намеренно невалидный ключ.
      localizeGuestSearchError("errors.guestSearch.doesNotExist", "en"),
    ).toBe(fallback);
  });

  it("exposes ru as the fallback locale constant", () => {
    expect(GUEST_SEARCH_FALLBACK_LOCALE).toBe("ru");
  });

  it("ru/kk/en differ for queryTooShort (real translations, not copies)", () => {
    const ru = localizeGuestSearchError(
      "errors.guestSearch.queryTooShort",
      "ru",
    );
    const kk = localizeGuestSearchError(
      "errors.guestSearch.queryTooShort",
      "kk",
    );
    const en = localizeGuestSearchError(
      "errors.guestSearch.queryTooShort",
      "en",
    );
    expect(new Set([ru, kk, en]).size).toBe(3);
  });
});
