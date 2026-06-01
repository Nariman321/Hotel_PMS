/**
 * Hotel PMS — чистый контракт Setup_Progress (task 9.2/9.8, Req 18.18).
 *
 * Вынесен из `setup-progress.ts` (там `import "server-only"`), чтобы
 * имена колонок и тип события аудита можно было импортировать в unit-
 * тестах без подъёма RSC-окружения. Модуль без runtime-зависимостей.
 */

import type { OnboardingStepKey } from "./steps";

/** Тип события AuditLog для изменения Setup_Progress (Req 18.18). */
export const SETUP_PROGRESS_EVENT = "SETUP_PROGRESS_UPDATE";

/** Колонка булева флага Setup_Progress на модели `Tenant` для каждого шага. */
export const SETUP_FLAG_COLUMN = {
  HOTEL_PROFILE: "setupHotelProfile",
  ROOM_TYPES: "setupRoomTypes",
  ROOMS: "setupRooms",
  BASE_RATE_PLAN: "setupBaseRatePlan",
  STAFF_USERS: "setupStaffUsers",
} as const satisfies Record<OnboardingStepKey, string>;

export type SetupFlagColumn = (typeof SETUP_FLAG_COLUMN)[OnboardingStepKey];
