/**
 * Hotel PMS — retry-политика отправки писем (task 10.2, Req 19.4, 19.5).
 *
 * Чистый модуль без зависимостей: вычисляет задержку перед повтором и
 * решает, исчерпаны ли повторы.
 *
 * Req 19.4: «повторять попытку отправки до 5 раз с экспоненциальной
 * задержкой 1, 2, 4, 8 и 16 минут между попытками». То есть поверх
 * первичной попытки выполняется до 5 ПОВТОРОВ; задержки перед повторами
 * 1, 2, 4, 8, 16 минут (5 значений = 5 повторов). Итого до 6 попыток
 * отправки. design §14.2 фиксирует то же через pg-boss
 * `{ retryLimit: 5, retryDelay: 60, retryBackoff: true }`.
 *
 * Req 19.5: когда все 5 повторов исчерпаны без успеха (6-я попытка тоже
 * неуспешна), задача переводится в `FAILED` без отката инициирующей
 * бизнес-операции.
 *
 * Семантика `attempts` в коде — число УЖЕ выполненных попыток отправки,
 * включая ту, что только что завершилась неудачей.
 */

/** Число повторов поверх первичной попытки (Req 19.4). */
export const MAX_EMAIL_RETRIES = 5;

/** Максимум попыток отправки всего: первичная + 5 повторов (Req 19.4). */
export const MAX_EMAIL_ATTEMPTS = MAX_EMAIL_RETRIES + 1; // 6

/** Базовая задержка перед первым повтором — 1 минута, в миллисекундах. */
export const BASE_RETRY_DELAY_MS = 60_000;

/**
 * Задержка (мс) перед повтором ПОСЛЕ `attemptsSoFar` неудачных попыток.
 * Экспоненциальный backoff с базой 1 мин (Req 19.4):
 *
 *   attemptsSoFar=1 → 60_000   (1 мин)   перед повтором №1 (2-я попытка)
 *   attemptsSoFar=2 → 120_000  (2 мин)   перед повтором №2
 *   attemptsSoFar=3 → 240_000  (4 мин)   перед повтором №3
 *   attemptsSoFar=4 → 480_000  (8 мин)   перед повтором №4
 *   attemptsSoFar=5 → 960_000  (16 мин)  перед повтором №5 (6-я попытка)
 *
 * Для `attemptsSoFar >= MAX_EMAIL_ATTEMPTS` повтора нет (см.
 * `shouldRetryAfterFailure`).
 */
export function retryDelayMs(attemptsSoFar: number): number {
  const n = Math.max(1, Math.floor(attemptsSoFar));
  return BASE_RETRY_DELAY_MS * 2 ** (n - 1);
}

/**
 * Нужно ли повторять отправку после `attemptsSoFar` неудачных попыток.
 * `true`, пока не исчерпаны все 5 повторов, т.е. пока выполнено меньше
 * `MAX_EMAIL_ATTEMPTS` (6) попыток (Req 19.4).
 */
export function shouldRetryAfterFailure(attemptsSoFar: number): boolean {
  return attemptsSoFar < MAX_EMAIL_ATTEMPTS;
}

/** Финальный исход после неудачной попытки. */
export type FailureOutcome =
  | { readonly kind: "retry"; readonly delayMs: number }
  | { readonly kind: "failed" };

/**
 * Решает исход после неудачной попытки: повтор с задержкой или
 * окончательный `FAILED` (Req 19.4, 19.5).
 */
export function failureOutcome(attemptsSoFar: number): FailureOutcome {
  if (shouldRetryAfterFailure(attemptsSoFar)) {
    return { kind: "retry", delayMs: retryDelayMs(attemptsSoFar) };
  }
  return { kind: "failed" };
}
