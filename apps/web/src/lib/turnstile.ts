import "server-only";

/**
 * Hotel PMS — серверная обёртка верификации Turnstile (task 8.8,
 * Req 17.32, 17.33). Логика — в `turnstile-core.ts` (без `server-only`,
 * юнит-тестируема); здесь только реэкспорт для серверного кода.
 */
export {
  isTurnstileEnabled,
  turnstileSiteKey,
  verifyTurnstile,
  type TurnstileResult,
} from "./turnstile-core";
