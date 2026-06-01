/**
 * Hotel PMS — `@hotel-pms/db` package barrel.
 *
 * Доменный код (`apps/web`, `apps/workers`) импортирует `prisma`,
 * `withTenant`, `tenantStorage` отсюда и НИЧЕГО НЕ ИМПОРТИРУЕТ
 * напрямую из `@prisma/client`. Это позволяет менять конфигурацию
 * клиента и обвязку RLS централизованно.
 */

export * from "./client.js";
export * from "./tenant-context.js";
export * from "./email-outbox.js";
export * from "./audit.js";
export * from "./guest-pii.js";
export * from "./audit-partitions.js";
export * from "./soft-delete.js";
