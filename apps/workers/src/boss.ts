/**
 * Hotel PMS — bootstrap pg-boss (task 10.2, design §10.2).
 *
 * pg-boss использует ту же managed PostgreSQL, что и приложение, со
 * схемой `pgboss` (отдельной от прикладных таблиц). Очереди и расписания
 * (`email-send`, `provisional-expire`, …) регистрируются поверх этого
 * инстанса; здесь — только подключение и retry-конфиг очереди писем.
 *
 * `DATABASE_URL` тот же, что у `apps/web`/`packages/db`. В проде worker
 * подключается под отдельной ролью `hotel_pms_worker` (design §10.2), но
 * connection string читается из env — конфигурация роли вне кода.
 */

import { PgBoss } from "pg-boss";

import { MAX_EMAIL_RETRIES } from "./email/retry.js";

/** Имя очереди отправки писем (design §10.1). */
export const EMAIL_SEND_QUEUE = "email-send";

/** Очередь экспирации PROVISIONAL броней (design §10.1, Req 17.31). */
export const PROVISIONAL_EXPIRE_QUEUE = "provisional-expire";

/** Очередь очистки ключей идемпотентности (Req 5.2). */
export const IDEMPOTENCY_CLEANUP_QUEUE = "idempotency-cleanup";

/** Очередь анонимизации PII по retention (Req 21.10). */
export const PII_ANONYMIZE_QUEUE = "pii-anonymize";

/** Очередь архивации партиций AuditLog (Req 13.6). */
export const AUDIT_ARCHIVE_QUEUE = "audit-archive";

/** Очередь верификации бэкапов (Req 20.5, 20.7, 20.8). */
export const BACKUP_VERIFY_QUEUE = "backup-verify";

/** Очередь уведомлений SUPER_ADMIN об ошибке бэкапа (Req 20.10). */
export const BACKUP_ALERT_QUEUE = "backup-alert";

/** Очередь (повторного) создания Backup_Snapshot (Req 20.10, task 16.2). */
export const BACKUP_CREATE_QUEUE = "backup-create";

/** Cron: каждую минуту (provisional-expire). */
export const PROVISIONAL_EXPIRE_CRON = "* * * * *";

/** Cron: каждый час в 0 минут (idempotency-cleanup). */
export const IDEMPOTENCY_CLEANUP_CRON = "0 * * * *";

/** Cron: каждый день в 03:00 (pii-anonymize, design §10.1). */
export const PII_ANONYMIZE_CRON = "0 3 * * *";

/** Cron: 1-го числа месяца в 04:00 (audit-archive, Req 13.6). */
export const AUDIT_ARCHIVE_CRON = "0 4 1 * *";

/** Cron: 1-го числа месяца в 05:00 (backup-verify, Req 20.5). */
export const BACKUP_VERIFY_CRON = "0 5 1 * *";

/** Cron: каждые 15 минут (backup-alert) — SLA уведомления 1 час (Req 20.10). */
export const BACKUP_ALERT_CRON = "*/15 * * * *";

/**
 * Retry-конфиг очереди `email-send` (Req 19.4, design §14.2):
 * 5 повторов, базовая задержка 60с, экспоненциальный backoff →
 * задержки 1, 2, 4, 8, 16 минут.
 */
export const EMAIL_SEND_RETRY_OPTIONS = {
  retryLimit: MAX_EMAIL_RETRIES,
  retryDelay: 60,
  retryBackoff: true,
} as const;

/** Создаёт инстанс pg-boss из `DATABASE_URL`. */
export function createBoss(connectionString: string): PgBoss {
  return new PgBoss({ connectionString, schema: "pgboss" });
}
