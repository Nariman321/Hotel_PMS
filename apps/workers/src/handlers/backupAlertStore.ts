/**
 * Hotel PMS — Prisma-backed store + email-notifier для `backup-alert`
 * (task 16.5, Req 20.10). BackupSnapshotMeta — глобальная таблица (RLS
 * нет), читаем/пишем через глобальный `prisma`.
 *
 * Повтор создания снапшота (`scheduleRetry`) ставится в ту же очередь
 * создания бэкапов. В v1 фактический воркер создания снапшота — внешняя
 * инфраструктура (logical dump в S3, task 16.2), поэтому здесь мы
 * публикуем задачу `backup-create` в pg-boss, которую подхватит этот
 * процесс. Имя очереди задаётся, инстанс pg-boss инжектируется.
 */

import { prisma } from "@hotel-pms/db";
import type { PgBoss } from "pg-boss";

import { selectProvider } from "../email/provider.js";
import {
  withAlertMarker,
  type AlertMessage,
  type AlertNotifier,
  type BackupAlertStore,
  type FailedBackup,
} from "./backupAlert.js";

export function prismaBackupAlertStore(
  boss: PgBoss | null,
  backupCreateQueue: string,
): BackupAlertStore {
  return {
    async listUnalertedFailures(): Promise<FailedBackup[]> {
      const rows = await prisma.backupSnapshotMeta.findMany({
        where: {
          status: "FAILED",
          // Без маркера `[alerted]` в notes (или notes пуст).
          NOT: { notes: { contains: "[alerted]" } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, createdAt: true, notes: true },
      });
      return rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        notes: r.notes,
      }));
    },

    async markAlerted(id: string): Promise<void> {
      const row = await prisma.backupSnapshotMeta.findUnique({
        where: { id },
        select: { notes: true },
      });
      await prisma.backupSnapshotMeta.update({
        where: { id },
        data: { notes: withAlertMarker(row?.notes ?? null).slice(0, 1000) },
      });
    },

    async scheduleRetry(failedSnapshotId: string): Promise<void> {
      if (!boss) {
        return;
      }
      // Идемпотентность по singletonKey: один retry на снапшот.
      await boss.send(
        backupCreateQueue,
        { reason: "retry_after_failure", failedSnapshotId },
        { singletonKey: `retry:${failedSnapshotId}` },
      );
    },
  };
}

/**
 * Email-notifier для SUPER_ADMIN. Получатель — `BACKUP_ALERT_EMAIL`
 * (SaaS-level env). Без него notifier выключен (`enabled=false`), и
 * `runBackupAlert` пропускает доставку (Req 20.10 — уведомление
 * откладывается до конфигурации получателя).
 */
export function envAlertNotifier(
  env: NodeJS.ProcessEnv = process.env,
): AlertNotifier {
  const recipient = env.BACKUP_ALERT_EMAIL;
  if (!recipient) {
    return {
      enabled: false,
      async notify() {
        /* no-op: получатель не сконфигурирован */
      },
    };
  }
  const provider = selectProvider(env);
  return {
    enabled: true,
    async notify(message: AlertMessage): Promise<void> {
      await provider.send({
        to: recipient,
        subject: message.subject,
        html: `<pre>${escapeHtml(message.text)}</pre>`,
        text: message.text,
      });
    },
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
