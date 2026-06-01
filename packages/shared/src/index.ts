/**
 * Hotel PMS — корневой barrel-экспорт shared-пакета.
 *
 * Потребители (`apps/web`, `apps/workers`) подключаются как
 * `import { formatKzt, DEFAULT_TZ, hotelSlugSchema } from
 * "@hotel-pms/shared"`. Для более узкого импорта доступны под-пути
 * `@hotel-pms/shared/money`, `@hotel-pms/shared/date` и
 * `@hotel-pms/shared/schemas` (см. `package.json` → `exports`).
 */

export * from "./money.js";
export * from "./date.js";
export * from "./pii.js";
export * from "./pii-anonymize.js";
export * from "./schemas/index.js";
