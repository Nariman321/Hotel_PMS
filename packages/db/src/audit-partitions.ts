/**
 * Hotel PMS — управление партициями AuditLog (tasks 13.6, 14.5, 1.8;
 * Req 13.6).
 *
 * AuditLog партиционируется по месяцам (миграция
 * `0008_audit_partitioning`). Эти helper'ы:
 *   - `ensureAuditPartitions(monthsAhead)` — создаёт недостающие
 *     партиции на N месяцев вперёд через SQL-функцию
 *     `create_audit_partition(month)` (Req 13.6 — партиции существуют);
 *   - `listAuditPartitions()` — перечисляет имена существующих партиций
 *     (для проверки наличия — task 13.6);
 *   - `detachOldAuditPartitions(retentionDays)` — отсоединяет партиции
 *     старше retention (365 дней) для переноса в холодное хранилище
 *     (`audit-archive` worker, task 14.5).
 *
 * Работают через глобальный `prisma` (AuditLog — append-only, операции
 * DDL/partition требуют owner-роли; это системные maintenance-задачи).
 */

import { prisma } from "./client.js";

/** Создаёт партиции AuditLog на текущий + `monthsAhead` месяцев. */
export async function ensureAuditPartitions(monthsAhead = 12): Promise<void> {
  for (let i = -1; i <= monthsAhead; i += 1) {
    // create_audit_partition idempotent (IF NOT EXISTS внутри функции).
    await prisma.$executeRawUnsafe(
      `SELECT create_audit_partition((date_trunc('month', now()) + ($1 || ' month')::interval)::date)`,
      String(i),
    );
  }
}

/** Имена существующих партиций AuditLog (например, `AuditLog_2026_05`). */
export async function listAuditPartitions(): Promise<string[]> {
  const rows = await prisma.$queryRawUnsafe<Array<{ relname: string }>>(
    `SELECT c.relname
       FROM pg_inherits i
       JOIN pg_class c ON c.oid = i.inhrelid
       JOIN pg_class p ON p.oid = i.inhparent
      WHERE p.relname = 'AuditLog'
      ORDER BY c.relname`,
  );
  return rows.map((r) => r.relname);
}

/**
 * Проверяет, что для интервала `[now − retentionDays, now]` существуют
 * соответствующие месячные партиции (Req 13.6). Возвращает список
 * отсутствующих суффиксов `YYYY_MM` (пустой = всё на месте).
 */
export async function missingRetentionPartitions(
  retentionDays = 365,
): Promise<string[]> {
  const existing = new Set(await listAuditPartitions());
  const missing: string[] = [];
  const now = new Date();
  const start = new Date(now.getTime() - retentionDays * 86_400_000);
  const cursor = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1),
  );
  while (cursor <= now) {
    const suffix = `${cursor.getUTCFullYear()}_${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
    if (!existing.has(`AuditLog_${suffix}`)) {
      missing.push(suffix);
    }
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return missing;
}

/**
 * Отсоединяет (DETACH) партиции старше `retentionDays` для последующего
 * переноса в холодное хранилище (task 14.5, Req 13.6). Возвращает имена
 * отсоединённых партиций. DETACH (а не DROP) сохраняет данные читаемыми
 * как отдельную таблицу — их выгружает архивный процесс.
 */
export async function detachOldAuditPartitions(
  retentionDays = 365,
): Promise<string[]> {
  const partitions = await listAuditPartitions();
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  const detached: string[] = [];
  for (const name of partitions) {
    // Имя вида AuditLog_YYYY_MM → конец месяца партиции.
    const m = name.match(/^AuditLog_(\d{4})_(\d{2})$/);
    if (!m) {
      continue;
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    // Конец месяца партиции (эксклюзивная верхняя граница).
    const partitionEnd = new Date(Date.UTC(year, month, 1));
    if (partitionEnd <= cutoff) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "AuditLog" DETACH PARTITION "${name}"`,
      );
      detached.push(name);
    }
  }
  return detached;
}
