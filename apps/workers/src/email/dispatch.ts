/**
 * Hotel PMS — чистая логика обработки одной EmailOutbox-записи
 * (task 10.2, Req 19.4, 19.5).
 *
 * `dispatchOutboxItem` отделена от pg-boss/Prisma, чтобы детерминированно
 * тестировать поведение: успешная отправка → SENT; ошибка → retry (пока
 * не исчерпан лимит) либо FAILED. Конкретный ввод/вывод в БД и enqueue
 * pg-boss-повтора делает worker-обвязка (`emailSend.ts`), передавая сюда
 * провайдера и отрендеренное письмо.
 */

import type { EmailMessage, EmailProvider } from "./provider.js";
import { failureOutcome, type FailureOutcome } from "./retry.js";

/** Минимальные поля outbox-записи, нужные для диспетча. */
export interface OutboxItem {
  readonly id: string;
  readonly attempts: number;
  readonly recipientEmail: string;
}

/** Результат обработки записи. */
export type DispatchResult =
  | { readonly status: "SENT" }
  | {
      readonly status: "RETRY";
      readonly delayMs: number;
      readonly attempts: number;
      readonly error: string;
    }
  | {
      readonly status: "FAILED";
      readonly attempts: number;
      readonly error: string;
    };

/**
 * Пытается отправить письмо `message` через `provider`. Возвращает
 * целевое состояние записи:
 *   - `SENT`   — успех;
 *   - `RETRY`  — ошибка, попытки не исчерпаны: указывает задержку и
 *                новое число попыток (для повторного enqueue);
 *   - `FAILED` — ошибка, лимит попыток исчерпан (Req 19.5: без отката
 *                бизнес-операции — это забота вызывающего worker'а).
 *
 * `item.attempts` — число попыток ДО текущей. После текущей неудачной
 * попытки число становится `attempts + 1`, и по нему считается исход.
 */
export async function dispatchOutboxItem(
  provider: EmailProvider,
  item: OutboxItem,
  message: EmailMessage,
): Promise<DispatchResult> {
  try {
    await provider.send(message);
    return { status: "SENT" };
  } catch (err) {
    const attempts = item.attempts + 1;
    const error = err instanceof Error ? err.message : String(err);
    const outcome: FailureOutcome = failureOutcome(attempts);
    if (outcome.kind === "retry") {
      return { status: "RETRY", delayMs: outcome.delayMs, attempts, error };
    }
    return { status: "FAILED", attempts, error };
  }
}
