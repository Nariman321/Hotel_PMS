import type { Prisma, TenantPrismaTransaction } from "@hotel-pms/db";

/**
 * Hotel PMS — централизованный helper ReservationChangeLog (task 4.5,
 * Req 5.12).
 *
 * Req 5.12 требует вести журнал изменений Reservation: на каждое
 * изменение — userId, метка времени и тип из закрытого перечисления.
 * Этот helper — единая точка записи: его вызывают ВСЕ бизнес-операции
 * над Reservation (create/update/cancel — фаза 4; check-in/out/no-show/
 * walk-in/reopen — фаза 5; add/reverse charge/payment — фаза 6),
 * передавая ТУ ЖЕ Prisma-транзакцию (`tx`), что гарантирует запись «в
 * той же транзакции, что и бизнес-операция» (Req 5.12, 13.3).
 *
 * Полный набор типов (совпадает с enum `ReservationChangeType` в
 * schema.prisma):
 *   CREATE, UPDATE_DATES, UPDATE_ROOM, UPDATE_GUEST, UPDATE_NOTES,
 *   CANCEL, CHECK_IN, CHECK_OUT, MARK_NO_SHOW, CONFIRM, EXPIRE,
 *   REOPEN_FOLIO, ADD_CHARGE, REVERSE_CHARGE, REVERSE_PAYMENT.
 *
 * `userId = null` → системное событие (auto-expire PROVISIONAL,
 * авто-LODGING и т.п.), что допускается схемой (`userId String?`).
 */

/**
 * Закрытый union типов изменения — зеркало enum `ReservationChangeType`.
 * Держим как литеральный тип, чтобы вызывающий код не мог передать
 * произвольную строку и опечатки ловились компилятором.
 */
export type ReservationChangeType =
  | "CREATE"
  | "UPDATE_DATES"
  | "UPDATE_ROOM"
  | "UPDATE_GUEST"
  | "UPDATE_NOTES"
  | "CANCEL"
  | "CHECK_IN"
  | "CHECK_OUT"
  | "MARK_NO_SHOW"
  | "CONFIRM"
  | "EXPIRE"
  | "REOPEN_FOLIO"
  | "ADD_CHARGE"
  | "REVERSE_CHARGE"
  | "REVERSE_PAYMENT";

/** Аргументы записи в журнал изменений Reservation. */
export interface RecordReservationChangeArgs {
  /** UUID тенанта (для денормализованного `tenantId` в логе). */
  readonly tenantId: string;
  /** UUID Reservation, к которому относится изменение. */
  readonly reservationId: string;
  /** UUID пользователя или `null` для системного события. */
  readonly userId: string | null;
  /** Тип изменения из закрытого перечисления (Req 5.12). */
  readonly changeType: ReservationChangeType;
  /** Произвольный сериализуемый снимок (before/after, reason, …). */
  readonly payload?: Prisma.InputJsonValue;
}

/**
 * Пишет одну запись `ReservationChangeLog` в переданной транзакции.
 *
 * Используется ВСЕМИ Server Actions жизненного цикла Reservation. Не
 * открывает свою транзакцию: получает `tx` от вызывающего, чтобы запись
 * журнала коммитилась/откатывалась вместе с бизнес-операцией (Req 5.12).
 */
export async function recordReservationChange(
  tx: TenantPrismaTransaction,
  args: RecordReservationChangeArgs,
): Promise<void> {
  await tx.reservationChangeLog.create({
    data: {
      tenantId: args.tenantId,
      reservationId: args.reservationId,
      userId: args.userId,
      changeType: args.changeType,
      payload: args.payload ?? {},
    },
  });
}
