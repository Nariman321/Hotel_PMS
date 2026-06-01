import "server-only";

import bcrypt from "bcryptjs";

/**
 * Hotel PMS — bcrypt password helpers (task 2.3).
 *
 * Req 2.2 требует bcrypt cost ≥ 10. Используем `12` как текущий
 * best-practice для веб-приложений: даёт ~150–250 ms на современном
 * железе, что пренебрежимо для логина и приглашений сотрудников
 * (Req 19.16, 19.17), но дорого для bruteforce.
 *
 * `bcryptjs` (pure-JS) выбран вместо нативного `bcrypt`:
 *   - не требует node-gyp / C++ toolchain в Docker и Vercel build;
 *   - совместим со всеми runtime'ами Next.js, кроме Edge (но мы
 *     хешируем только в Server Actions / Route Handlers, которые
 *     идут в Node runtime).
 *
 * `"server-only"` гарантирует, что этот модуль не утечёт в
 * клиентский bundle (компилятор Next.js отвергнет любой импорт
 * из RSC-client / Client Component).
 */

const BCRYPT_COST = 12;

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

/**
 * Хешировать пароль bcrypt'ом с фактором стоимости 12.
 *
 * Бросает, если длина не в диапазоне 8..128 (Req 2.1) — это последний
 * рубеж проверки, основная валидация выполняется в zod-схемах вызывающих
 * Server Actions.
 */
export async function hashPassword(plain: string): Promise<string> {
  if (
    typeof plain !== "string" ||
    plain.length < PASSWORD_MIN_LENGTH ||
    plain.length > PASSWORD_MAX_LENGTH
  ) {
    throw new Error(
      `[passwords] hashPassword: length must be in [${PASSWORD_MIN_LENGTH}..${PASSWORD_MAX_LENGTH}]`,
    );
  }
  return bcrypt.hash(plain, BCRYPT_COST);
}

/**
 * Проверить пароль против сохранённого bcrypt-хеша. Возвращает
 * `false`, если хеш повреждён / не bcrypt — без бросков, чтобы
 * вызывающий код мог трактовать это как failed login.
 */
export async function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  if (typeof plain !== "string" || typeof hash !== "string" || !hash) {
    return false;
  }
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}
