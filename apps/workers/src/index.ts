/**
 * Точка входа фонового процесса воркеров Hotel PMS.
 *
 * Поднимает pg-boss поверх той же managed PostgreSQL (`DATABASE_URL`) и
 * регистрирует очереди:
 *   - `email-send` (task 10.2) — отправка писем с retry 1/2/4/8/16м;
 *   - `provisional-expire` (task 14.2) — cron 1/мин, экспирация
 *     PROVISIONAL броней (Req 17.31);
 *   - `idempotency-cleanup` (task 14.6) — cron 1/час, чистка ключей.
 *
 * Также поднимает health-endpoint (task 14.1) для проб оркестратора.
 *
 * Жизненный цикл:
 *   1. Старт health-сервера + pg-boss (если задан DATABASE_URL).
 *   2. Если DATABASE_URL не задан — no-op heartbeat (dev/CI без БД).
 *   3. Graceful shutdown по SIGINT / SIGTERM / SIGBREAK.
 */

import type { Server } from "node:http";

import { DEFAULT_TZ } from "@hotel-pms/shared";
import type { PgBoss } from "pg-boss";

import {
  EMAIL_SEND_QUEUE,
  EMAIL_SEND_RETRY_OPTIONS,
  AUDIT_ARCHIVE_CRON,
  AUDIT_ARCHIVE_QUEUE,
  BACKUP_ALERT_CRON,
  BACKUP_ALERT_QUEUE,
  BACKUP_CREATE_QUEUE,
  BACKUP_VERIFY_CRON,
  BACKUP_VERIFY_QUEUE,
  IDEMPOTENCY_CLEANUP_CRON,
  IDEMPOTENCY_CLEANUP_QUEUE,
  PII_ANONYMIZE_CRON,
  PII_ANONYMIZE_QUEUE,
  PROVISIONAL_EXPIRE_CRON,
  PROVISIONAL_EXPIRE_QUEUE,
  createBoss,
} from "./boss.js";
import { runAuditArchive } from "./handlers/auditArchive.js";
import { runBackupAlert } from "./handlers/backupAlert.js";
import {
  envAlertNotifier,
  prismaBackupAlertStore,
} from "./handlers/backupAlertStore.js";
import {
  noopBackupVerifier,
  runBackupVerify,
} from "./handlers/backupVerify.js";
import { prismaBackupStore } from "./handlers/backupVerifyStore.js";
import { handleEmailSend, type EmailSendJob } from "./handlers/emailSend.js";
import { runIdempotencyCleanup } from "./handlers/idempotencyCleanup.js";
import { runPiiAnonymize } from "./handlers/piiAnonymize.js";
import { prismaAnonymizeStore } from "./handlers/piiAnonymizeStore.js";
import { runProvisionalExpire } from "./handlers/provisionalExpire.js";
import { prismaExpireStore } from "./handlers/provisionalExpireStore.js";
import { startHealthServer } from "./health.js";

const HEARTBEAT_INTERVAL_MS = 30_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;

let isShuttingDown = false;
let heartbeatTimer: NodeJS.Timeout | null = null;
let boss: PgBoss | null = null;
let healthServer: Server | null = null;
let bossHealthy = false;

function log(message: string): void {
  // eslint-disable-next-line no-console
  console.log(`[workers] ${message}`);
}

function startHeartbeat(): void {
  heartbeatTimer = setInterval(() => {
    log("workers heartbeat");
  }, HEARTBEAT_INTERVAL_MS);
}

function stopHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

/** Очередь `email-send` с retry 1/2/4/8/16 минут (Req 19.4). */
async function registerEmailWorker(b: PgBoss): Promise<void> {
  await b.work<EmailSendJob>(
    EMAIL_SEND_QUEUE,
    { localConcurrency: 4 },
    async (jobs) => {
      for (const job of jobs) {
        await handleEmailSend(job.data);
      }
    },
  );
  log(
    `registered worker: ${EMAIL_SEND_QUEUE} (retry ${EMAIL_SEND_RETRY_OPTIONS.retryLimit}x)`,
  );
}

/** Cron-очередь `provisional-expire` (Req 17.31). */
async function registerProvisionalExpire(b: PgBoss): Promise<void> {
  const store = prismaExpireStore();
  await b.work(PROVISIONAL_EXPIRE_QUEUE, async () => {
    const result = await runProvisionalExpire(store);
    if (result.cancelled > 0) {
      log(
        `provisional-expire: cancelled ${result.cancelled}/${result.scanned}`,
      );
    }
  });
  await b.schedule(PROVISIONAL_EXPIRE_QUEUE, PROVISIONAL_EXPIRE_CRON);
  log(
    `registered worker: ${PROVISIONAL_EXPIRE_QUEUE} (cron "${PROVISIONAL_EXPIRE_CRON}")`,
  );
}

/** Cron-очередь `idempotency-cleanup` (Req 5.2). */
async function registerIdempotencyCleanup(b: PgBoss): Promise<void> {
  await b.work(IDEMPOTENCY_CLEANUP_QUEUE, async () => {
    const result = await runIdempotencyCleanup();
    if (result.deleted > 0) {
      log(`idempotency-cleanup: deleted ${result.deleted}`);
    }
  });
  await b.schedule(IDEMPOTENCY_CLEANUP_QUEUE, IDEMPOTENCY_CLEANUP_CRON);
  log(
    `registered worker: ${IDEMPOTENCY_CLEANUP_QUEUE} (cron "${IDEMPOTENCY_CLEANUP_CRON}")`,
  );
}

/** Cron-очередь `pii-anonymize` (Req 21.10). */
async function registerPiiAnonymize(b: PgBoss): Promise<void> {
  const store = prismaAnonymizeStore();
  await b.work(PII_ANONYMIZE_QUEUE, async () => {
    const result = await runPiiAnonymize(store);
    if (result.anonymized > 0) {
      log(`pii-anonymize: anonymized ${result.anonymized}/${result.scanned}`);
    }
  });
  await b.schedule(PII_ANONYMIZE_QUEUE, PII_ANONYMIZE_CRON);
  log(
    `registered worker: ${PII_ANONYMIZE_QUEUE} (cron "${PII_ANONYMIZE_CRON}")`,
  );
}

/** Cron-очередь `audit-archive` (Req 13.6). */
async function registerAuditArchive(b: PgBoss): Promise<void> {
  await b.work(AUDIT_ARCHIVE_QUEUE, async () => {
    const result = await runAuditArchive();
    if (result.detached.length > 0) {
      log(`audit-archive: detached ${result.detached.length} partitions`);
    }
  });
  await b.schedule(AUDIT_ARCHIVE_QUEUE, AUDIT_ARCHIVE_CRON);
  log(
    `registered worker: ${AUDIT_ARCHIVE_QUEUE} (cron "${AUDIT_ARCHIVE_CRON}")`,
  );
}

/** Cron-очередь `backup-verify` (Req 20.5, 20.7, 20.8). */
async function registerBackupVerify(b: PgBoss): Promise<void> {
  const store = prismaBackupStore();
  await b.work(BACKUP_VERIFY_QUEUE, async () => {
    const { outcome } = await runBackupVerify(store, noopBackupVerifier);
    if (outcome.kind !== "skipped") {
      log(`backup-verify: ${outcome.kind}`);
    }
  });
  await b.schedule(BACKUP_VERIFY_QUEUE, BACKUP_VERIFY_CRON);
  log(
    `registered worker: ${BACKUP_VERIFY_QUEUE} (cron "${BACKUP_VERIFY_CRON}")`,
  );
}

/** Cron-очередь `backup-alert` — уведомление SUPER_ADMIN (Req 20.10). */
async function registerBackupAlert(b: PgBoss): Promise<void> {
  const store = prismaBackupAlertStore(b, BACKUP_CREATE_QUEUE);
  const notifier = envAlertNotifier();
  await b.work(BACKUP_ALERT_QUEUE, async () => {
    const result = await runBackupAlert(store, notifier);
    if (result.alerted.length > 0 || result.retried.length > 0) {
      log(
        `backup-alert: alerted ${result.alerted.length}, retried ${result.retried.length}` +
          (result.skippedNoRecipient ? " (no recipient configured)" : ""),
      );
    }
  });
  await b.schedule(BACKUP_ALERT_QUEUE, BACKUP_ALERT_CRON);
  log(`registered worker: ${BACKUP_ALERT_QUEUE} (cron "${BACKUP_ALERT_CRON}")`);
}

async function startBoss(connectionString: string): Promise<void> {
  boss = createBoss(connectionString);
  boss.on("error", (err: unknown) => {
    log(`pg-boss error: ${err instanceof Error ? err.message : String(err)}`);
  });
  await boss.start();
  bossHealthy = true;
  log("pg-boss started");
  await registerEmailWorker(boss);
  await registerProvisionalExpire(boss);
  await registerIdempotencyCleanup(boss);
  await registerPiiAnonymize(boss);
  await registerAuditArchive(boss);
  await registerBackupVerify(boss);
  await registerBackupAlert(boss);
}

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  bossHealthy = false;

  log(`received ${signal}, shutting down gracefully`);
  stopHeartbeat();

  const forceExitTimer = setTimeout(() => {
    log(`forced exit after ${SHUTDOWN_TIMEOUT_MS}ms`);
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    if (healthServer) {
      healthServer.close();
    }
    if (boss) {
      await boss.stop({ graceful: true });
      log("pg-boss stopped");
    }
  } catch (err) {
    log(
      `error during shutdown: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  log("shutdown complete");
  process.exit(0);
}

function registerSignalHandlers(): void {
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  // На Windows POSIX-сигналы не доставляются напрямую; SIGBREAK —
  // canonical Windows-эквивалент Ctrl+C для консольных Node-процессов.
  process.on("SIGBREAK", () => void shutdown("SIGBREAK"));

  process.on("uncaughtException", (err) => {
    log(
      `uncaughtException: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
    );
    void shutdown("SIGTERM");
  });
  process.on("unhandledRejection", (reason) => {
    log(
      `unhandledRejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
    );
    void shutdown("SIGTERM");
  });
}

async function main(): Promise<void> {
  log(`Hotel PMS workers started (pid=${process.pid})`);
  log(`workers timezone default: ${DEFAULT_TZ}`);
  registerSignalHandlers();

  // Health-endpoint: healthy, когда pg-boss запущен (или в no-DB режиме
  // процесс просто жив). Поднимаем до старта pg-boss для readiness-проб.
  healthServer = startHealthServer(
    () => bossHealthy || !process.env.DATABASE_URL,
  );
  log("health endpoint listening");

  const connectionString = process.env.DATABASE_URL;
  if (connectionString) {
    try {
      await startBoss(connectionString);
    } catch (err) {
      log(
        `failed to start pg-boss: ${err instanceof Error ? err.message : String(err)}`,
      );
      startHeartbeat();
    }
  } else {
    log("DATABASE_URL not set — running no-op heartbeat (no queues)");
    startHeartbeat();
  }
}

void main();
