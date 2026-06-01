/**
 * Hotel PMS — чистая арифметика скользящего окна rate-limit (task 8.9).
 *
 * Без `server-only`/Prisma — импортируется и из server-кода
 * (`rate-limit.ts`), и из vitest. Минутные бакеты приближают окно 60с.
 */

export const RATE_LIMIT_WINDOW_MS = 60_000;

/** Начало минутного бакета для метки времени (UTC, усечение до минуты). */
export function bucketStart(atMs: number): Date {
  return new Date(
    Math.floor(atMs / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS,
  );
}

/** Достигнут ли лимит при сумме счётчиков `total` и пороге `limit`. */
export function isLimited(total: number, limit: number): boolean {
  return total >= limit;
}
