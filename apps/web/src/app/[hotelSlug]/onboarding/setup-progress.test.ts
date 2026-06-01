import { describe, expect, it } from "vitest";

import { ONBOARDING_STEP_KEYS } from "./steps";
import {
  SETUP_FLAG_COLUMN,
  SETUP_PROGRESS_EVENT,
} from "./setup-progress-flags";

/**
 * Тесты контракта Setup_Progress → AuditLog (task 9.8, Req 18.18).
 *
 * Сам `setSetupFlag` пишет в БД и проверяется интеграционно (фаза 18);
 * здесь фиксируем чистый контракт маппинга шаг→колонка и имя события,
 * чтобы случайное переименование колонки/события не прошло незамеченным.
 */

describe("SETUP_FLAG_COLUMN (Req 18.18)", () => {
  it("покрывает все пять шагов", () => {
    for (const key of ONBOARDING_STEP_KEYS) {
      expect(SETUP_FLAG_COLUMN[key]).toBeTypeOf("string");
    }
    expect(Object.keys(SETUP_FLAG_COLUMN).sort()).toEqual(
      [...ONBOARDING_STEP_KEYS].sort(),
    );
  });

  it("маппит шаги на колонки Tenant.setup*", () => {
    expect(SETUP_FLAG_COLUMN.HOTEL_PROFILE).toBe("setupHotelProfile");
    expect(SETUP_FLAG_COLUMN.ROOM_TYPES).toBe("setupRoomTypes");
    expect(SETUP_FLAG_COLUMN.ROOMS).toBe("setupRooms");
    expect(SETUP_FLAG_COLUMN.BASE_RATE_PLAN).toBe("setupBaseRatePlan");
    expect(SETUP_FLAG_COLUMN.STAFF_USERS).toBe("setupStaffUsers");
  });

  it("колонки уникальны", () => {
    const cols = Object.values(SETUP_FLAG_COLUMN);
    expect(new Set(cols).size).toBe(cols.length);
  });

  it("имя события аудита стабильно", () => {
    expect(SETUP_PROGRESS_EVENT).toBe("SETUP_PROGRESS_UPDATE");
  });
});
