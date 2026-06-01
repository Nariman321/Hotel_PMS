/**
 * Hotel PMS — worker `audit-archive` (task 14.5, Req 13.6).
 *
 * Раз в месяц: (1) досоздаёт месячные партиции AuditLog вперёд, чтобы
 * новые записи всегда попадали в готовую партицию (Req 13.6); (2)
 * отсоединяет партиции старше retention (365 дней) для переноса в
 * холодное хранилище. Сам экспорт detached-партиций в архив — забота
 * инфраструктуры; здесь — DETACH (данные остаются читаемыми отдельной
 * таблицей).
 *
 * Опциональный воркер (design §10.1): на малых объёмах можно не включать.
 */

import { detachOldAuditPartitions, ensureAuditPartitions } from "@hotel-pms/db";

export interface AuditArchiveResult {
  readonly detached: readonly string[];
}

export async function runAuditArchive(
  retentionDays = 365,
): Promise<AuditArchiveResult> {
  // Гарантируем партиции на год вперёд (Req 13.6).
  await ensureAuditPartitions(12);
  // Отсоединяем устаревшие (> retention).
  const detached = await detachOldAuditPartitions(retentionDays);
  return { detached };
}
