import { createHash } from "node:crypto";

/**
 * Hotel PMS — расчёт сигнатуры состояния Booking_Grid для ETag
 * (task 4.9, Req 4.10, 10.7, 17.21).
 *
 * Чистый модуль: из снимка видимого окна (брони + статусы уборки)
 * строит детерминированную строку и её SHA-256. Сигнатура меняется
 * тогда и только тогда, когда меняется отображаемое состояние сетки —
 * это позволяет long-polling'у отдавать `304 Not Modified`, пока ничего
 * не изменилось, и сигналить клиенту об обновлении за ≤5 секунд.
 *
 * Включаем в сигнатуру: per-reservation (id, roomId, статус, даты) и
 * per-room housekeeping-статус (Req 10.7 — изменения уборки тоже должны
 * распространяться в сетку). Порядок элементов нормализуем сортировкой,
 * чтобы сигнатура не зависела от порядка строк из БД.
 */

export interface GridSignatureReservation {
  readonly id: string;
  readonly roomId: string;
  readonly status: string;
  readonly checkInIso: string;
  readonly checkOutIso: string;
}

export interface GridSignatureRoom {
  readonly id: string;
  readonly housekeepingStatus: string;
}

export interface GridSignatureInput {
  readonly startIso: string;
  readonly span: number;
  readonly reservations: readonly GridSignatureReservation[];
  readonly rooms: readonly GridSignatureRoom[];
}

/**
 * Строит детерминированную каноническую строку состояния окна.
 * Экспортируется отдельно от хэша для прозрачного тестирования.
 */
export function canonicalGridState(input: GridSignatureInput): string {
  const reservations = [...input.reservations]
    .map(
      (r) => `${r.id}:${r.roomId}:${r.status}:${r.checkInIso}:${r.checkOutIso}`,
    )
    .sort();
  const rooms = [...input.rooms]
    .map((r) => `${r.id}:${r.housekeepingStatus}`)
    .sort();

  return [
    `w=${input.startIso}/${input.span}`,
    `res=[${reservations.join("|")}]`,
    `rooms=[${rooms.join("|")}]`,
  ].join(";");
}

/**
 * SHA-256 hex от канонической строки состояния. Возвращается клиенту
 * как ETag (в двойных кавычках формирует вызывающий route handler).
 */
export function computeGridSignature(input: GridSignatureInput): string {
  return createHash("sha256").update(canonicalGridState(input)).digest("hex");
}
