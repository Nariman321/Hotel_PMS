/**
 * Hotel PMS — worker `idempotency-cleanup` (task 14.6, Req 5.2).
 *
 * Раз в час удаляет ключи идемпотентности с истёкшим `expiresAt`
 * (`createdAt + 24h`). `IdempotencyKey` — глобальная таблица (RLS нет,
 * design.md §4.4), поэтому удаляем через глобальный `prisma` одним
 * `deleteMany`. Возвращает число удалённых для логирования.
 */

import { prisma } from "@hotel-pms/db";

export interface CleanupResult {
  readonly deleted: number;
}

export async function runIdempotencyCleanup(
  nowMs: number = Date.now(),
): Promise<CleanupResult> {
  const result = await prisma.idempotencyKey.deleteMany({
    where: { expiresAt: { lt: new Date(nowMs) } },
  });
  return { deleted: result.count };
}
