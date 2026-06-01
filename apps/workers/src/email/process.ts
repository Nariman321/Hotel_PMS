/**
 * Hotel PMS — обработка одной EmailOutbox-задачи worker'ом (task 10.2,
 * Req 19.4, 19.5).
 *
 * `processEmailOutbox` оркеструет: загрузить запись → если уже SENT,
 * выйти (идемпотентность) → отрендерить → отправить через провайдер →
 * обновить состояние (SENT | PENDING+attempts для повтора | FAILED) и при
 * окончательном FAILED записать аудит `EMAIL_FAILED` (Req 19.5).
 *
 * Доступ к данным абстрагирован интерфейсом `OutboxStore`, чтобы логику
 * можно было детерминированно тестировать без pg-boss/Prisma. Реальная
 * реализация (`prismaOutboxStore`) живёт в handler'е и оперирует через
 * `withTenant`.
 *
 * Возврат — финальный статус, который handler транслирует pg-boss: при
 * `RETRY` бросает, чтобы pg-boss выполнил повтор по backoff; при `SENT`
 * и `FAILED` завершается успешно (job не должен повторяться).
 */

import type { EmailProvider } from "./provider.js";
import type {
  EmailRenderer,
  OutboxEmailType,
  OutboxLanguage,
} from "./renderer.js";
import { dispatchOutboxItem, type DispatchResult } from "./dispatch.js";

/** Запись outbox, как её отдаёт store. */
export interface OutboxRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly type: OutboxEmailType;
  readonly language: OutboxLanguage;
  readonly recipientEmail: string;
  readonly status: "PENDING" | "SENT" | "FAILED";
  readonly attempts: number;
  readonly payload: Record<string, unknown>;
}

/** Абстракция доступа к данным для обработки письма. */
export interface OutboxStore {
  /** Загрузить запись по id (или null, если не найдена). */
  load(id: string): Promise<OutboxRecord | null>;
  /**
   * Можно ли ещё отправлять это письмо. Для STAFF_INVITATION возвращает
   * `false`, если связанное приглашение больше не `PENDING` (REVOKED /
   * ACCEPTED / EXPIRED) — Req 19.20. По умолчанию (нет реализации) —
   * считается отправляемым.
   */
  isSendable?(record: OutboxRecord): Promise<boolean>;
  /**
   * Превышен ли лимит писем на получателя (Req 19.23): >10
   * BOOKING_CONFIRMATION на один email за скользящий час. Если `true`,
   * письмо помечается `FAILED` без отправки (Req 19.24). По умолчанию —
   * не превышен.
   */
  isOverRecipientLimit?(record: OutboxRecord): Promise<boolean>;
  /** Пометить SENT + аудит EMAIL_SENT (Req 19.26). */
  markSent(record: OutboxRecord, attempts: number): Promise<void>;
  /** Пометить «пропущено» (не отправляем, но job завершён). */
  markSkipped(record: OutboxRecord): Promise<void>;
  /** Обновить число попыток, оставив PENDING (для повтора). */
  bumpAttempts(id: string, attempts: number, error: string): Promise<void>;
  /** Пометить FAILED + аудит EMAIL_FAILED (Req 19.5). */
  markFailed(
    record: OutboxRecord,
    attempts: number,
    error: string,
  ): Promise<void>;
}

export type ProcessResult =
  | { readonly kind: "sent" }
  | { readonly kind: "skipped" }
  | { readonly kind: "failed" }
  | {
      readonly kind: "retry";
      readonly delayMs: number;
      readonly error: string;
    };

/**
 * Обрабатывает одну outbox-запись. Идемпотентно: повторный вызов для уже
 * SENT-записи ничего не отправляет (`skipped`).
 */
export async function processEmailOutbox(
  store: OutboxStore,
  provider: EmailProvider,
  renderer: EmailRenderer,
  outboxId: string,
): Promise<ProcessResult> {
  const record = await store.load(outboxId);
  if (!record) {
    // Запись исчезла (например, откат) — нечего отправлять.
    return { kind: "skipped" };
  }
  if (record.status === "SENT") {
    // Уже отправлено — не дублируем (идемпотентность retry pg-boss).
    return { kind: "skipped" };
  }

  // Req 19.20: не отправлять STAFF_INVITATION для REVOKED/ACCEPTED/EXPIRED
  // приглашения. Если письмо больше не отправляемо — помечаем SENT-эквивалент
  // (пропуск), чтобы pg-boss не повторял.
  if (store.isSendable) {
    const sendable = await store.isSendable(record);
    if (!sendable) {
      await store.markSkipped(record);
      return { kind: "skipped" };
    }
  }

  // Req 19.23, 19.24: лимит 10 BOOKING_CONFIRMATION на email-получателя в
  // час. При превышении — FAILED без отправки и аудит EMAIL_FAILED.
  if (store.isOverRecipientLimit) {
    const over = await store.isOverRecipientLimit(record);
    if (over) {
      await store.markFailed(
        record,
        record.attempts,
        "recipient_hourly_limit_exceeded",
      );
      return { kind: "failed" };
    }
  }

  const message = await renderer.render({
    type: record.type,
    language: record.language,
    recipientEmail: record.recipientEmail,
    payload: record.payload,
  });

  const result: DispatchResult = await dispatchOutboxItem(
    provider,
    {
      id: record.id,
      attempts: record.attempts,
      recipientEmail: record.recipientEmail,
    },
    message,
  );

  if (result.status === "SENT") {
    await store.markSent(record, record.attempts + 1);
    return { kind: "sent" };
  }
  if (result.status === "RETRY") {
    await store.bumpAttempts(record.id, result.attempts, result.error);
    return { kind: "retry", delayMs: result.delayMs, error: result.error };
  }
  // FAILED (Req 19.5): статус FAILED + аудит, без отката бизнес-операции.
  await store.markFailed(record, result.attempts, result.error);
  return { kind: "failed" };
}
