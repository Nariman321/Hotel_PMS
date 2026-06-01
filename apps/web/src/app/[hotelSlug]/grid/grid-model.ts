/**
 * Hotel PMS — чистая модель Booking_Grid (task 4.6, Req 4.1–4.4, 4.11).
 *
 * Без Prisma/Next.js: вычисляет видимый диапазон Stay_Date, колонки-даты
 * и раскладку блоков Reservation по строкам Room. Выделено отдельно,
 * чтобы покрыть unit-тестами раскладку (clamp по краям окна, span,
 * полуоткрытая семантика `[checkIn, checkOut)`) детерминированно.
 *
 * Семантика (Req 4.2): блок начинается в колонке даты заезда и
 * заканчивается в колонке, ПРЕДШЕСТВУЮЩЕЙ дате выезда. Заезд 10-го,
 * выезд 12-го → занимает колонки 10 и 11 (2 ячейки), не 12.
 */

/** Допустимые длины окна Booking_Grid в днях (Req 4.4). */
export const GRID_SPANS = [7, 14, 30] as const;
export type GridSpan = (typeof GRID_SPANS)[number];

/** Длина окна по умолчанию — 14 дней (Req 4.3). */
export const GRID_DEFAULT_SPAN: GridSpan = 14;

const MS_PER_DAY = 86_400_000;

/** Нормализует произвольное число к допустимой длине окна (Req 4.4). */
export function normalizeGridSpan(value: unknown): GridSpan {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value.trim())
        : NaN;
  return (GRID_SPANS as readonly number[]).includes(n)
    ? (n as GridSpan)
    : GRID_DEFAULT_SPAN;
}

/** ISO `YYYY-MM-DD` → миллисекунды UTC midnight. */
export function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** Миллисекунды UTC → ISO `YYYY-MM-DD`. */
export function utcMsToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Сдвигает диапазон `[checkInIso, checkOutIso)` на `deltaDays` суток
 * (целое, может быть отрицательным). Длительность (число ночей)
 * сохраняется. Используется drag-and-drop'ом Booking_Grid (task 4.8):
 * перенос блока на N колонок = сдвиг обеих границ на N дней.
 */
export function shiftIsoRange(
  checkInIso: string,
  checkOutIso: string,
  deltaDays: number,
): { checkInIso: string; checkOutIso: string } {
  const shift = Math.trunc(deltaDays) * MS_PER_DAY;
  return {
    checkInIso: utcMsToIso(isoToUtcMs(checkInIso) + shift),
    checkOutIso: utcMsToIso(isoToUtcMs(checkOutIso) + shift),
  };
}

/**
 * Строит массив ISO-дат колонок: `span` подряд идущих Stay_Date,
 * начиная со `startIso` включительно (Req 4.1, 4.3).
 */
export function buildColumns(startIso: string, span: GridSpan): string[] {
  const startMs = isoToUtcMs(startIso);
  const cols: string[] = [];
  for (let i = 0; i < span; i += 1) {
    cols.push(utcMsToIso(startMs + i * MS_PER_DAY));
  }
  return cols;
}

/** Reservation в виде, достаточном для раскладки (даты — ISO). */
export interface GridReservationInput {
  readonly id: string;
  readonly roomId: string;
  readonly checkInIso: string;
  readonly checkOutIso: string;
  readonly status: string;
}

/** Размещённый блок: индекс стартовой колонки и число занятых колонок. */
export interface GridReservationBlock {
  readonly id: string;
  readonly status: string;
  /** Индекс первой видимой колонки (0-based). */
  readonly startIndex: number;
  /** Число занятых колонок в пределах окна (≥1). */
  readonly span: number;
  /** Блок обрезан слева (заезд раньше начала окна). */
  readonly clippedStart: boolean;
  /** Блок обрезан справа (выезд позже конца окна). */
  readonly clippedEnd: boolean;
}

/**
 * Раскладывает одно Reservation в блок относительно окна `[startIso,
 * startIso+span)`.
 *
 * Возвращает `null`, если бронь НЕ пересекает окно (полностью раньше
 * или позже). Иначе — блок с clamp по краям окна.
 *
 * Полуоткрытость (Req 4.2): занятые Stay_Date — `[checkIn, checkOut)`.
 * Последняя занятая колонка = `checkOut - 1` день.
 */
export function layoutReservation(
  res: GridReservationInput,
  startIso: string,
  span: GridSpan,
): GridReservationBlock | null {
  const windowStartMs = isoToUtcMs(startIso);
  const windowEndExclusiveMs = windowStartMs + span * MS_PER_DAY;

  const inMs = isoToUtcMs(res.checkInIso);
  // checkOut исключительна → последняя занятая дата = checkOut - 1 день.
  const lastOccupiedMs = isoToUtcMs(res.checkOutIso) - MS_PER_DAY;

  // Нет пересечения с окном.
  if (lastOccupiedMs < windowStartMs || inMs >= windowEndExclusiveMs) {
    return null;
  }

  const clampedStartMs = Math.max(inMs, windowStartMs);
  const clampedEndMs = Math.min(
    lastOccupiedMs,
    windowEndExclusiveMs - MS_PER_DAY,
  );

  const startIndex = Math.round((clampedStartMs - windowStartMs) / MS_PER_DAY);
  const endIndex = Math.round((clampedEndMs - windowStartMs) / MS_PER_DAY);

  return {
    id: res.id,
    status: res.status,
    startIndex,
    span: endIndex - startIndex + 1,
    clippedStart: inMs < windowStartMs,
    clippedEnd: lastOccupiedMs > windowEndExclusiveMs - MS_PER_DAY,
  };
}

/** Строка сетки: Room + размещённые в окне блоки броней. */
export interface GridRow {
  readonly roomId: string;
  readonly blocks: readonly GridReservationBlock[];
}

/**
 * Группирует брони по Room и раскладывает каждую в окне. Брони, не
 * пересекающие окно, отбрасываются. Внутри строки блоки сортируются по
 * `startIndex` для стабильного рендера.
 */
export function buildGridRows(
  roomIds: readonly string[],
  reservations: readonly GridReservationInput[],
  startIso: string,
  span: GridSpan,
): GridRow[] {
  const byRoom = new Map<string, GridReservationBlock[]>();
  for (const id of roomIds) {
    byRoom.set(id, []);
  }
  for (const res of reservations) {
    const bucket = byRoom.get(res.roomId);
    if (!bucket) {
      continue; // бронь на Room вне переданного списка — пропускаем.
    }
    const block = layoutReservation(res, startIso, span);
    if (block) {
      bucket.push(block);
    }
  }
  return roomIds.map((roomId) => ({
    roomId,
    blocks: (byRoom.get(roomId) ?? []).sort(
      (a, b) => a.startIndex - b.startIndex,
    ),
  }));
}
