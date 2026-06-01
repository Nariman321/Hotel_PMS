import "server-only";

import { prisma } from "@hotel-pms/db";

/**
 * Hotel PMS — LoginAttempt-учёт и lockout (task 2.4, Req 2.13).
 *
 * Требование 2.13:
 *   «IF в течение 15 минут зафиксировано 5 неуспешных попыток входа
 *    для одного и того же адреса электронной почты, THEN THE Auth_Service
 *    SHALL блокировать дальнейшие попытки входа для этого адреса
 *    электронной почты на 15 минут.»
 *
 * Реализация — скользящее окно (sliding window).
 *   `isLockedOut(email)` считает НЕУСПЕШНЫЕ попытки за последние 15 минут
 *   и возвращает `true`, если их `>= MAX_FAILURES` (5).
 *
 * Почему этого достаточно для «блокировать на 15 минут»:
 *   каждая из 5 неудачных попыток лежит внутри 15-минутного окна, поэтому
 *   сразу после 5-й неудачи счётчик = 5 и вход заблокирован. Блокировка
 *   естественно сохраняется до тех пор, пока неудачные попытки не «состарятся»
 *   и не выпадут из окна (т.е. пока с момента последней неудачи не пройдёт
 *   15 минут). Это стандартный sliding-window lockout, эквивалентный
 *   «5 неудач → блок на 15 минут», и не требует отдельного поля lockedUntil.
 *
 *   Следствие (acceptance task 2.4): пока email заблокирован, даже ПОПЫТКА
 *   с верным паролем отклоняется — `isLockedOut` проверяется ДО сверки
 *   пароля в `authorize()` (см. apps/web/src/auth.ts).
 *
 * Email нормализуется к нижнему регистру при подсчёте и записи, чтобы
 * атакующий не мог обойти лимит вариацией регистра (`User@x.kz` vs `user@x.kz`).
 *
 * Таблица `LoginAttempt` — глобальная инфраструктурная (RLS не включён,
 * см. design.md §4.4), поэтому используем глобальный `prisma`
 * (роль BYPASSRLS) напрямую без `withTenant`.
 *
 * `"server-only"` гарантирует, что модуль не попадёт в клиентский bundle.
 */

/** Порог неуспешных попыток за окно, после которого вход блокируется (Req 2.13). */
const MAX_FAILURES = 5;

/** Длина скользящего окна в минутах (Req 2.13). */
const WINDOW_MINUTES = 15;

const WINDOW_MS = WINDOW_MINUTES * 60 * 1000;

/**
 * Нормализует email к каноничному виду для учёта попыток: trim + lowercase.
 * Совпадает с тем, как email хранится/сравнивается в логине.
 */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Возвращает `true`, если email сейчас заблокирован для входа:
 * за последние `WINDOW_MINUTES` минут зафиксировано `>= MAX_FAILURES`
 * неуспешных попыток входа (Req 2.13).
 *
 * Используется в `authorize()` ДО сверки пароля — поэтому корректный
 * пароль во время блокировки тоже отклоняется (acceptance task 2.4).
 */
export async function isLockedOut(email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  const windowStart = new Date(Date.now() - WINDOW_MS);

  const failures = await prisma.loginAttempt.count({
    where: {
      email: normalized,
      success: false,
      attemptedAt: { gte: windowStart },
    },
  });

  return failures >= MAX_FAILURES;
}

/**
 * Фиксирует попытку входа (успешную или нет) в таблице `LoginAttempt`.
 *
 * Пишем КАЖДУЮ попытку, включая успешные — это даёт аудиторский след и
 * не мешает lockout-подсчёту (тот фильтрует `success: false`).
 *
 * @param email   email из формы логина (нормализуется к lowercase).
 * @param success `true` — полный успех (user найден, активен, пароль верный),
 *                `false` — любой провал (нет user, деактивирован, неверный
 *                пароль, чужой тенант, заблокировано).
 * @param ip      IP клиента (`x-forwarded-for` / `x-real-ip`) или `null`,
 *                если адрес недоступен.
 */
export async function recordAttempt(
  email: string,
  success: boolean,
  ip: string | null,
): Promise<void> {
  await prisma.loginAttempt.create({
    data: {
      email: normalizeEmail(email),
      success,
      ip: ip ?? null,
    },
  });
}

/** Экспорт констант для тестов и переиспользования. */
export const LOGIN_LOCKOUT = {
  MAX_FAILURES,
  WINDOW_MINUTES,
} as const;
