/**
 * Hotel PMS — worker `pii-anonymize` (task 14.3, Req 21.10).
 *
 * Раз в сутки анонимизирует Guest, у которых НЕТ Reservation с фактическим
 * выселением (`checkedOutAt`) позднее, чем 7 лет назад — то есть данные
 * пережили retention-срок (Req 21.10). Анонимизация — детерминированные
 * плейсхолдеры (Req 21.3) + аудит `PII_ANONYMIZE` с `userId = SYSTEM`.
 *
 * Оркестрация отделена от Prisma (`AnonymizeStore`) для тестируемости.
 */

/** Кандидат на анонимизацию. */
export interface AnonymizationCandidate {
  readonly guestId: string;
  readonly tenantId: string;
}

export interface AnonymizeStore {
  /** Находит Guest за пределами 7-летнего retention (Req 21.10). */
  findExpiredGuests(
    cutoffMs: number,
  ): Promise<readonly AnonymizationCandidate[]>;
  /** Анонимизирует одного Guest + аудит (userId=SYSTEM). `true` при успехе. */
  anonymize(candidate: AnonymizationCandidate): Promise<boolean>;
}

/** 7 лет в миллисекундах (по 365.25 дней). */
export const RETENTION_WINDOW_MS = Math.round(7 * 365.25 * 24 * 60 * 60 * 1000);

export interface AnonymizeResult {
  readonly scanned: number;
  readonly anonymized: number;
}

/**
 * Прогон: вычисляет cutoff (now − 7 лет), находит просроченных гостей и
 * анонимизирует каждого. Ошибка по одному не срывает остальных.
 */
export async function runPiiAnonymize(
  store: AnonymizeStore,
  nowMs: number = Date.now(),
): Promise<AnonymizeResult> {
  const cutoffMs = nowMs - RETENTION_WINDOW_MS;
  const candidates = await store.findExpiredGuests(cutoffMs);
  let anonymized = 0;
  for (const candidate of candidates) {
    try {
      const ok = await store.anonymize(candidate);
      if (ok) {
        anonymized += 1;
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        `[pii-anonymize] failed for guest ${candidate.guestId}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return { scanned: candidates.length, anonymized };
}
