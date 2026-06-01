/**
 * Hotel PMS — worker `provisional-expire` (task 14.2, Req 17.31).
 *
 * Раз в минуту сканирует PROVISIONAL Reservation с `provisionalUntil <
 * now()` и переводит их в CANCELLED. На каждую — в ОДНОЙ транзакции:
 * обновление статуса + запись `EXPIRE` в ReservationChangeLog +
 * `RESERVATION_CANCEL`/`EXPIRE` в AuditLog с `userId = SYSTEM` (Req 17.31,
 * 13.3).
 *
 * Доступ к данным абстрагирован `ExpireStore`, чтобы оркестрацию можно
 * было детерминированно тестировать без Prisma/pg-boss. Реальная
 * реализация (`prismaExpireStore`) сканирует через глобальный `prisma` и
 * выполняет per-tenant операции через `withTenant`.
 */

/** Запись истёкшей брони. */
export interface ExpiringReservation {
  readonly id: string;
  readonly tenantId: string;
}

/** Абстракция доступа к данным для экспирации. */
export interface ExpireStore {
  /** Находит PROVISIONAL брони с истёкшим `provisionalUntil`. */
  findExpired(nowMs: number): Promise<readonly ExpiringReservation[]>;
  /**
   * Отменяет одну бронь (status → CANCELLED) + ChangeLog `EXPIRE` +
   * AuditLog в одной транзакции. Возвращает `true`, если бронь была
   * действительно переведена (всё ещё PROVISIONAL на момент апдейта).
   */
  cancelExpired(reservation: ExpiringReservation): Promise<boolean>;
}

export interface ExpireResult {
  readonly scanned: number;
  readonly cancelled: number;
}

/**
 * Обрабатывает один прогон экспирации: находит истёкшие и отменяет
 * каждую. Ошибка по одной броне не должна срывать остальные — логируем и
 * продолжаем.
 */
export async function runProvisionalExpire(
  store: ExpireStore,
  nowMs: number = Date.now(),
): Promise<ExpireResult> {
  const expired = await store.findExpired(nowMs);
  let cancelled = 0;
  for (const reservation of expired) {
    try {
      const ok = await store.cancelExpired(reservation);
      if (ok) {
        cancelled += 1;
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        `[provisional-expire] failed to cancel ${reservation.id}:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return { scanned: expired.length, cancelled };
}
