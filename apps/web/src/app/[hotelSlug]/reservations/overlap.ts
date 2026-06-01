import { Prisma } from "@hotel-pms/db";

/**
 * Hotel PMS — детектор нарушения EXCLUDE constraint `reservation_no_overlap`
 * (task 4.2, Req 5.4, 5.9).
 *
 * Пересечение Stay_Date диапазонов на одном Room для активных статусов
 * (`BOOKED`, `CHECKED_IN`, `PROVISIONAL`) предотвращается на уровне БД
 * GiST EXCLUDE constraint'ом (миграция `0002_exclude_constraints`).
 * Нарушение поднимается как PostgreSQL ошибка класса `23P01`
 * (`exclusion_violation`). Этот модуль распознаёт её надёжно и
 * предоставляет переиспользуемый предикат для `createReservation`
 * (task 4.1), `updateReservation` (task 4.3, Req 5.9) и `walkIn`
 * (task 5.4).
 *
 * Почему отдельный чистый модуль. Конфликт ловится в нескольких Server
 * Actions; единый детектор гарантирует одинаковую трактовку и даёт
 * точку для unit-тестов без поднятия БД (мокаем форму ошибки Prisma).
 *
 * Как Prisma поднимает 23P01. Constraint'ы, не маппящиеся на known-codes
 * Prisma (P2002 unique и т.п.), приходят как:
 *   - `PrismaClientKnownRequestError` с `code = "P2010"` (raw query) или
 *     `code = "P2034"`, у которых SQLSTATE лежит в `meta.code`;
 *   - либо `PrismaClientUnknownRequestError`, где SQLSTATE доступен
 *     только в тексте `message`.
 * Поэтому проверяем `meta.code`, `meta.constraint` и текст сообщения —
 * это покрывает все наблюдаемые формы без хрупкой привязки к одной.
 */

/** PostgreSQL SQLSTATE класса нарушения EXCLUDE constraint. */
export const SQLSTATE_EXCLUSION_VIOLATION = "23P01";

/** Имя constraint'а из миграции `0002_exclude_constraints`. */
export const RESERVATION_OVERLAP_CONSTRAINT = "reservation_no_overlap";

/**
 * Достаёт строковое поле из `meta`-объекта Prisma-ошибки, если оно есть.
 */
function metaString(meta: unknown, field: string): string | undefined {
  if (meta && typeof meta === "object" && field in meta) {
    const value = (meta as Record<string, unknown>)[field];
    return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

/**
 * Является ли ошибка нарушением EXCLUDE constraint пересечения
 * бронирований (Req 5.4 / 5.9).
 *
 * Распознаёт нарушение по любому из признаков:
 *   - SQLSTATE `23P01` в `meta.code`;
 *   - имя constraint'а `reservation_no_overlap` в `meta.constraint`;
 *   - подстрока `23P01` или имени constraint'а в тексте `message`.
 */
export function isReservationOverlapError(err: unknown): boolean {
  if (
    err instanceof Prisma.PrismaClientKnownRequestError ||
    err instanceof Prisma.PrismaClientUnknownRequestError
  ) {
    const meta = (err as { meta?: unknown }).meta;
    if (metaString(meta, "code") === SQLSTATE_EXCLUSION_VIOLATION) {
      return true;
    }
    const constraint = metaString(meta, "constraint");
    if (constraint && constraint.includes(RESERVATION_OVERLAP_CONSTRAINT)) {
      return true;
    }
    const message = typeof err.message === "string" ? err.message : "";
    if (
      message.includes(SQLSTATE_EXCLUSION_VIOLATION) ||
      message.includes(RESERVATION_OVERLAP_CONSTRAINT)
    ) {
      return true;
    }
  }
  return false;
}
