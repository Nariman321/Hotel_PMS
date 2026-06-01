import "server-only";

import { prisma } from "@hotel-pms/db";

import {
  bucketStart,
  isLimited,
  RATE_LIMIT_WINDOW_MS,
} from "./rate-limit-window";

/**
 * Hotel PMS — rate-limiting на скользящем окне через PostgreSQL
 * `RateLimitBucket` (task 8.9, Req 17.23, 17.24).
 *
 * Booking_Engine ограничивает запросы с одного IP: не более `limit`
 * (60) за 60с скользящего окна. Реализация — минутные бакеты: берём
 * текущую минуту и предыдущую (приближённое скользящее окно) и
 * суммируем счётчики. Инкремент текущего бакета — атомарный upsert
 * (`@@unique(scope, key, windowStart)`).
 *
 * Чистая арифметика окна — в `./rate-limit-window` (юнит-тесты);
 * обращение к БД — здесь. `RateLimitBucket` — глобальная таблица,
 * доступ через глобальный `prisma`.
 */

const WINDOW_MS = RATE_LIMIT_WINDOW_MS;

export interface RateLimitResult {
  readonly allowed: boolean;
  /** Сколько запросов уже учтено в окне (включая текущий, если allowed). */
  readonly count: number;
  readonly limit: number;
}

/**
 * Проверяет и инкрементирует счётчик для `(scope, key)`. Возвращает
 * `allowed=false`, если за последние 60 секунд уже было ≥ `limit`
 * запросов (Req 17.23). Текущий бакет инкрементируется только если
 * запрос разрешён.
 *
 * @param scope  логическая область, напр. `BOOKING_ENGINE_IP`.
 * @param key    идентификатор клиента, напр. `ip:1.2.3.4`.
 * @param limit  максимум запросов в окне (по умолчанию 60).
 */
export async function checkRateLimit(
  scope: string,
  key: string,
  limit = 60,
): Promise<RateLimitResult> {
  const now = Date.now();
  const current = bucketStart(now);
  const previous = new Date(current.getTime() - WINDOW_MS);

  // Сумма за текущий и предыдущий бакеты ≈ скользящее окно 60с.
  const recent = await prisma.rateLimitBucket.findMany({
    where: { scope, key, windowStart: { in: [current, previous] } },
    select: { count: true },
  });
  const total = recent.reduce((acc, b) => acc + b.count, 0);

  if (isLimited(total, limit)) {
    return { allowed: false, count: total, limit };
  }

  // Атомарный инкремент текущего бакета.
  await prisma.rateLimitBucket.upsert({
    where: {
      scope_key_windowStart: { scope, key, windowStart: current },
    },
    create: { scope, key, windowStart: current, count: 1 },
    update: { count: { increment: 1 } },
  });

  return { allowed: true, count: total + 1, limit };
}
