/**
 * Hotel PMS — worker `backup-alert` (task 16.5, Req 20.10).
 *
 * Req 20.10: если создание Backup_Snapshot завершилось ошибкой, System
 * уведомляет SUPER_ADMIN в течение 1 часа, повторно запускает создание
 * снапшота и фиксирует запись об ошибке в журнале операций.
 *
 * Этот модуль — чистая оркестрация поверх трёх абстракций:
 *   - `BackupAlertStore` читает FAILED-снапшоты и помечает обработанные
 *     (dedup через маркер в `notes`, без изменения схемы), а также
 *     ставит повторное создание снапшота в очередь (`scheduleRetry`);
 *   - `AlertNotifier` доставляет уведомление SUPER_ADMIN (e-mail через
 *     общий EmailProvider; без сконфигурированного получателя — no-op);
 *   - часы (`now`) инжектируются для детерминизма.
 *
 * Cron воркера — каждые 15 минут (см. boss.ts), что укладывается в SLA
 * 1 час (Req 20.10). Повторная обработка одного и того же снапшота
 * исключается маркером `[alerted]` в `notes`.
 */

/** Маркер в `notes`, означающий, что по снапшоту уже уведомили. */
export const ALERT_MARKER = "[alerted]";

/** SLA уведомления SUPER_ADMIN об ошибке бэкапа — 1 час (Req 20.10). */
export const ALERT_SLA_MS = 60 * 60 * 1000;

export interface FailedBackup {
  readonly id: string;
  readonly createdAt: Date;
  readonly notes: string | null;
}

/** Содержимое уведомления SUPER_ADMIN. */
export interface AlertMessage {
  readonly subject: string;
  readonly text: string;
}

export interface AlertNotifier {
  /** Сконфигурирован ли получатель (SaaS-level env). */
  readonly enabled: boolean;
  /** Доставить уведомление SUPER_ADMIN. */
  notify(message: AlertMessage): Promise<void>;
}

export interface BackupAlertStore {
  /** FAILED-снапшоты без маркера `[alerted]` в notes. */
  listUnalertedFailures(): Promise<FailedBackup[]>;
  /** Дописать маркер `[alerted]` в notes снапшота (idempotent). */
  markAlerted(id: string): Promise<void>;
  /** Поставить повторное создание снапшота в очередь (Req 20.10). */
  scheduleRetry(failedSnapshotId: string): Promise<void>;
}

export interface BackupAlertResult {
  readonly scanned: number;
  readonly alerted: readonly string[];
  readonly retried: readonly string[];
  readonly skippedNoRecipient: boolean;
}

/** Уже уведомляли по этому снапшоту? */
export function isAlreadyAlerted(notes: string | null): boolean {
  return typeof notes === "string" && notes.includes(ALERT_MARKER);
}

/** Дописывает маркер `[alerted]` к notes, не дублируя его. */
export function withAlertMarker(notes: string | null): string {
  if (isAlreadyAlerted(notes)) {
    return notes as string;
  }
  const base = (notes ?? "").trim();
  return base.length > 0 ? `${base} ${ALERT_MARKER}` : ALERT_MARKER;
}

/** Формирует текст уведомления SUPER_ADMIN об ошибке бэкапа. */
export function buildAlertMessage(snapshot: FailedBackup): AlertMessage {
  const iso = snapshot.createdAt.toISOString();
  const reason = (snapshot.notes ?? "").replace(ALERT_MARKER, "").trim();
  return {
    subject: `[Hotel PMS] Ошибка резервного копирования (${snapshot.id})`,
    text:
      `Создание резервной копии завершилось ошибкой.\n\n` +
      `Snapshot ID: ${snapshot.id}\n` +
      `Время: ${iso}\n` +
      `Причина: ${reason || "не указана"}\n\n` +
      `Запущен автоматический повтор создания снапшота. ` +
      `Проверьте журнал операций в /admin/backups.`,
  };
}

/**
 * Один прогон: по каждому необработанному FAILED-снапшоту уведомить
 * SUPER_ADMIN (если получатель сконфигурирован), запустить повтор
 * создания и пометить снапшот как обработанный (Req 20.10).
 *
 * Если получатель не сконфигурирован — уведомление пропускается, но
 * маркер НЕ ставится (чтобы уведомить, как только получатель появится),
 * а повтор всё равно ставится в очередь.
 */
export async function runBackupAlert(
  store: BackupAlertStore,
  notifier: AlertNotifier,
): Promise<BackupAlertResult> {
  const failures = await store.listUnalertedFailures();
  const alerted: string[] = [];
  const retried: string[] = [];

  for (const snapshot of failures) {
    // Повтор создания снапшота — всегда (Req 20.10), идемпотентно по id.
    try {
      await store.scheduleRetry(snapshot.id);
      retried.push(snapshot.id);
    } catch {
      // Сбой постановки повтора не должен срывать обработку остальных.
    }

    if (!notifier.enabled) {
      // Нет получателя — уведомление отложено, маркер не ставим.
      continue;
    }
    try {
      await notifier.notify(buildAlertMessage(snapshot));
      await store.markAlerted(snapshot.id);
      alerted.push(snapshot.id);
    } catch {
      // Сбой доставки → не помечаем, повторим на следующем тике.
    }
  }

  return {
    scanned: failures.length,
    alerted,
    retried,
    skippedNoRecipient: !notifier.enabled,
  };
}

/** No-op notifier для окружений без сконфигурированного получателя. */
export const noopAlertNotifier: AlertNotifier = {
  enabled: false,
  async notify() {
    /* no-op */
  },
};
