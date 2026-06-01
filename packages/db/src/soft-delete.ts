/**
 * Hotel PMS — soft-delete для Room / Room_Type (task 15.5, Req 23.1–23.4).
 *
 * Доменные запросы по Room/RoomType ВСЕГДА фильтруют `deletedAt: null`
 * (Req 23.2): шахматка, Booking_Engine, онбординг, отчёты не видят
 * удалённые записи. Удаление — мягкое (`deletedAt = now()`), исторические
 * ссылки Reservation остаются разрешимыми (Req 23.3).
 *
 * Здесь — переиспользуемые where-хелперы и отдельный admin-scope
 * `withDeleted`, который ЯВНО включает soft-deleted записи (Req 23.4) —
 * например, для разрешения исторической ссылки Reservation на удалённый
 * Room через admin-инструменты.
 *
 * Это тонкие чистые helper'ы (без Prisma-зависимости в рантайме), чтобы
 * единообразно применять фильтр и не «забыть» его в новых запросах.
 */

/** Where-фрагмент «только активные» (deletedAt IS NULL) — Req 23.2. */
export const ACTIVE_ONLY = { deletedAt: null } as const;

/**
 * Admin-scope: явно НЕ фильтровать по deletedAt (включает soft-deleted).
 * Возвращает пустой объект — вызывающий осознанно отказывается от фильтра
 * (Req 23.4 `findIncludingDeleted`).
 */
export const WITH_DELETED = {} as const;

/**
 * Оборачивает произвольный where тенант-скоупом + фильтром активности.
 * Гарантирует, что доменный запрос по Room/RoomType не вернёт
 * soft-deleted записи (Req 23.2).
 */
export function activeScope<T extends Record<string, unknown>>(
  where: T,
): T & { readonly deletedAt: null } {
  return { ...where, deletedAt: null };
}

/**
 * Admin-scope обёртка: возвращает where как есть (включая удалённые).
 * Используется только в admin-инструментах для разрешения исторических
 * ссылок (Req 23.3, 23.4) — НЕ в доменных путях.
 */
export function includingDeletedScope<T extends Record<string, unknown>>(
  where: T,
): T {
  return where;
}
