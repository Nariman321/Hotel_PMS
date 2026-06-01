/**
 * Hotel PMS — unit-тесты чистой арифметики rate-limit (task 8.9, Req
 * 17.23, 17.24). Обращение к БД (`checkRateLimit`) тестируется
 * интеграционно (фаза 18); здесь — `bucketStart`/`isLimited`.
 *
 * Validates: Requirements 17.23, 17.24
 */

import { describe, expect, it } from "vitest";

import { bucketStart, isLimited } from "./rate-limit-window";

describe("bucketStart — усечение до минуты UTC", () => {
  it("truncates to the start of the minute", () => {
    const ms = Date.parse("2026-06-10T12:34:56.789Z");
    expect(bucketStart(ms).toISOString()).toBe("2026-06-10T12:34:00.000Z");
  });

  it("exact minute boundary stays the same", () => {
    const ms = Date.parse("2026-06-10T12:34:00.000Z");
    expect(bucketStart(ms).toISOString()).toBe("2026-06-10T12:34:00.000Z");
  });

  it("two timestamps in the same minute share a bucket", () => {
    const a = bucketStart(Date.parse("2026-06-10T12:34:01.000Z"));
    const b = bucketStart(Date.parse("2026-06-10T12:34:59.000Z"));
    expect(a.getTime()).toBe(b.getTime());
  });
});

describe("isLimited — порог окна", () => {
  it.each<[total: number, limit: number, expected: boolean]>([
    [0, 60, false],
    [59, 60, false],
    [60, 60, true],
    [61, 60, true],
  ])("total=%i limit=%i → %s", (total, limit, expected) => {
    expect(isLimited(total, limit)).toBe(expected);
  });
});
