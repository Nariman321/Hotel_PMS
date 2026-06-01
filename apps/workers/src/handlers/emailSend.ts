/**
 * Hotel PMS — pg-boss handler очереди `email-send` (task 10.2, Req 19.4,
 * 19.5, design §14.2).
 *
 * Job несёт `{ outboxId }`. Handler грузит запись EmailOutbox, отправляет
 * через выбранный провайдер (Resend → SMTP → test) и обновляет состояние.
 * При `RETRY` бросает ошибку, чтобы pg-boss выполнил повтор по backoff
 * (1/2/4/8/16 минут, EMAIL_SEND_RETRY_OPTIONS). При окончательном FAILED
 * пишет аудит `EMAIL_FAILED` (userId=SYSTEM, outcome=FAILURE, Req 19.5) и
 * завершается успешно (job не повторяется).
 *
 * Доступ к данным. `EmailOutbox`/`AuditLog` — tenant-scoped (RLS). Но
 * worker — доверенный системный процесс: он узнаёт `tenantId` из самой
 * job/записи. Чтобы корректно работать под RLS, операции по конкретному
 * тенанту выполняются через `withTenant(tenantId, …)`. Первичная загрузка
 * записи по id идёт через глобальный `prisma` (BYPASSRLS) — id уникален и
 * не раскрывает кросс-тенантных данных, а tenantId берём из строки.
 */

import { prisma, withTenant } from "@hotel-pms/db";
import { maskEmail } from "@hotel-pms/shared";

import { selectProvider } from "../email/provider.js";
import {
  ReactEmailRenderer,
  type OutboxEmailType,
  type OutboxLanguage,
} from "../email/renderer.js";
import {
  processEmailOutbox,
  type OutboxRecord,
  type OutboxStore,
} from "../email/process.js";

/** Полезная нагрузка job'а очереди email-send. */
export interface EmailSendJob {
  readonly outboxId: string;
}

const renderer = new ReactEmailRenderer();

/** Создаёт Prisma-backed `OutboxStore` для конкретной обработки. */
function prismaOutboxStore(): OutboxStore {
  return {
    async load(id) {
      const row = await prisma.emailOutbox.findUnique({
        where: { id },
        select: {
          id: true,
          tenantId: true,
          type: true,
          language: true,
          recipientEmail: true,
          status: true,
          attempts: true,
          payload: true,
        },
      });
      if (!row) {
        return null;
      }
      const record: OutboxRecord = {
        id: row.id,
        tenantId: row.tenantId,
        type: row.type as OutboxEmailType,
        language: row.language as OutboxLanguage,
        recipientEmail: row.recipientEmail,
        status: row.status as "PENDING" | "SENT" | "FAILED",
        attempts: row.attempts,
        payload:
          row.payload && typeof row.payload === "object"
            ? (row.payload as Record<string, unknown>)
            : {},
      };
      return record;
    },

    async isSendable(record) {
      // Req 19.20: STAFF_INVITATION не отправляется, если связанное
      // приглашение больше не PENDING (REVOKED / ACCEPTED / EXPIRED).
      if (record.type !== "STAFF_INVITATION") {
        return true;
      }
      const relatedId =
        typeof record.payload.invitationId === "string"
          ? (record.payload.invitationId as string)
          : null;
      // relatedEntityId хранится на самой записи outbox; достаём его.
      const row = await prisma.emailOutbox.findUnique({
        where: { id: record.id },
        select: { relatedEntityId: true },
      });
      const invitationId = row?.relatedEntityId ?? relatedId;
      if (!invitationId) {
        return true;
      }
      const invitation = await prisma.invitation.findUnique({
        where: { id: invitationId },
        select: { status: true },
      });
      return invitation?.status === "PENDING";
    },

    async isOverRecipientLimit(record) {
      // Req 19.23: не более 10 BOOKING_CONFIRMATION на один email-получателя
      // за скользящий час. Считаем уже отправленные (SENT) письма этого типа
      // тому же получателю в окне; при достижении лимита текущее письмо
      // помечается FAILED (Req 19.24).
      if (record.type !== "BOOKING_CONFIRMATION") {
        return false;
      }
      const since = new Date(Date.now() - 60 * 60 * 1000);
      const sentCount = await prisma.emailOutbox.count({
        where: {
          tenantId: record.tenantId,
          type: "BOOKING_CONFIRMATION",
          recipientEmail: record.recipientEmail,
          status: "SENT",
          lastAttemptAt: { gte: since },
        },
      });
      return sentCount >= 10;
    },

    async markSent(record, attempts) {
      // Статус SENT + аудит EMAIL_SENT (Req 19.26): tenantId, связанная
      // сущность, маскированный email получателя, outcome SUCCESS.
      await withTenant(record.tenantId, async (tx) => {
        await tx.emailOutbox.update({
          where: { id: record.id },
          data: { status: "SENT", attempts, lastAttemptAt: new Date() },
        });
        const related = await tx.emailOutbox.findUnique({
          where: { id: record.id },
          select: { relatedEntityId: true },
        });
        await tx.auditLog.create({
          data: {
            tenantId: record.tenantId,
            userId: "SYSTEM",
            eventType: "EMAIL_SENT",
            entityType: "EmailOutbox",
            entityId: related?.relatedEntityId ?? record.id,
            outcome: "SUCCESS",
            payload: {
              type: record.type,
              // Маскированный email (Req 19.26, 19.28).
              maskedEmail: maskEmail(record.recipientEmail),
            },
          },
        });
      });
    },

    async markSkipped(record) {
      // Письмо не отправляется (Req 19.20): помечаем SENT, чтобы pg-boss
      // не повторял, без аудита EMAIL_SENT (фактической отправки не было).
      await prisma.emailOutbox.update({
        where: { id: record.id },
        data: { status: "SENT", lastAttemptAt: new Date() },
      });
    },

    async bumpAttempts(id, attempts, error) {
      await prisma.emailOutbox.update({
        where: { id },
        data: {
          attempts,
          lastAttemptAt: new Date(),
          lastError: error.slice(0, 1000),
        },
      });
    },

    async markFailed(record, attempts, error) {
      // Статус FAILED + аудит EMAIL_FAILED в одной транзакции тенанта
      // (Req 19.5, 13.3). userId='SYSTEM', outcome=FAILURE. Email
      // маскируется в аудите (Req 19.26): пишем только домен.
      await withTenant(record.tenantId, async (tx) => {
        await tx.emailOutbox.update({
          where: { id: record.id },
          data: {
            status: "FAILED",
            attempts,
            lastAttemptAt: new Date(),
            lastError: error.slice(0, 1000),
          },
        });
        await tx.auditLog.create({
          data: {
            tenantId: record.tenantId,
            userId: "SYSTEM",
            eventType: "EMAIL_FAILED",
            entityType: "EmailOutbox",
            entityId: record.id,
            outcome: "FAILURE",
            payload: {
              type: record.type,
              // Маскированный email (Req 19.26, 19.27, 19.28).
              maskedEmail: maskEmail(record.recipientEmail),
              attempts,
              error: error.slice(0, 1000),
            },
          },
        });
      });
    },
  };
}

/**
 * Обрабатывает один job email-send. Бросает при `retry`, чтобы pg-boss
 * выполнил повтор по backoff; завершается без ошибки при sent/failed/
 * skipped.
 */
export async function handleEmailSend(job: EmailSendJob): Promise<void> {
  const provider = selectProvider();
  const store = prismaOutboxStore();
  const result = await processEmailOutbox(
    store,
    provider,
    renderer,
    job.outboxId,
  );
  if (result.kind === "retry") {
    // Сигнал pg-boss выполнить повтор (backoff в EMAIL_SEND_RETRY_OPTIONS).
    throw new Error(`email-send retry: ${result.error}`);
  }
}
