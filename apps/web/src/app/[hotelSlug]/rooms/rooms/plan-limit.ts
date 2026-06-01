/**
 * Hotel PMS — чистая логика enforcement лимита Room из Subscription_Plan
 * (task 3.8, Req 11.5).
 *
 * Чистый модуль БЕЗ Prisma/Next.js: решает, можно ли создать ещё один
 * Room, исходя из текущего числа активных Room и лимита плана. Это
 * выделено отдельно, чтобы покрыть граничные случаи unit-тестами
 * детерминированно (лимит достигнут / превышен / нет плана).
 *
 * Req 11.5: «когда текущее число Room тенанта БОЛЬШЕ ИЛИ РАВНО лимиту
 * Room действующего Subscription_Plan, System SHALL отклонить создание
 * Room». То есть блокируем при `currentRoomCount >= roomLimit`.
 *
 * Семантика отсутствия плана. Если у тенанта НЕ назначен план
 * (`subscriptionPlanId IS NULL`) или план не найден, лимит не
 * применяется (план — обязательная часть биллинга, но на ранних
 * тенантах его может ещё не быть; Req 11.5 говорит про «действующий
 * Subscription_Plan тенанта»). Это сознательное решение: не блокировать
 * работу тенанта без назначенного плана. Назначение плана — забота
 * SUPER_ADMIN (task 3.7).
 */

/** Результат проверки лимита. */
export interface PlanLimitDecision {
  /** Можно ли создать ещё один Room. */
  readonly allowed: boolean;
  /** Лимит активного плана (null — план не назначен / не применяется). */
  readonly roomLimit: number | null;
}

/**
 * Решает, разрешено ли создание Room.
 *
 * @param currentRoomCount  число активных (deletedAt IS NULL) Room тенанта.
 * @param roomLimit         лимит плана или `null`, если план не назначен.
 */
export function evaluateRoomLimit(
  currentRoomCount: number,
  roomLimit: number | null | undefined,
): PlanLimitDecision {
  // Нет плана / лимит не задан → ограничение не применяется (Req 11.5
  // действует только при «действующем Subscription_Plan»).
  if (roomLimit === null || roomLimit === undefined) {
    return { allowed: true, roomLimit: null };
  }

  // Req 11.5: блок при currentRoomCount >= roomLimit.
  return {
    allowed: currentRoomCount < roomLimit,
    roomLimit,
  };
}
