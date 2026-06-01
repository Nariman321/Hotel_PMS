/**
 * Hotel PMS — преобразование `Prisma P2002` (unique violation) в
 * `RoomTypeFieldErrors` (task 3.1).
 *
 * Чистый модуль БЕЗ директивы `"use server"`. Любой не-async-экспорт из
 * `"use server"`-модуля Next.js 14 запрещает, поэтому маппер живёт
 * отдельным файлом — его удобно покрыть unit-тестами без подъёма
 * Prisma.
 *
 * Назначение: defense-in-depth поверх pre-check'а уникальности `code`.
 * Между `findFirst({ code, deletedAt: null })` и `tx.roomType.create()`
 * другой запрос может успеть занять тот же код в том же тенанте; в этом
 * случае Postgres вернёт unique violation на индексе
 * `RoomType_tenantId_code_active_key` (см. миграцию
 * `0002_partial_unique_indexes`), и мы трактуем его так же, как
 * pre-check, — `code: errors.roomType.codeTaken` (Req 3.3).
 */

import type { Prisma } from "@hotel-pms/db";

import type { RoomTypeFieldErrors } from "./validation";

/**
 * Маппер `Prisma.PrismaClientKnownRequestError(P2002)` →
 * `RoomTypeFieldErrors`.
 *
 * `meta.target` для P2002 — `string[]` имён колонок нарушенного индекса.
 * Некоторые сборки Prisma возвращают строку вместо массива —
 * нормализуем оба формата к `string[]`. Если индекс не наш (теоретически
 * — будущая чужая unique-constraint), возвращаем пустой объект, и
 * вызывающий код рендерит общий `errors.roomType.unknown`.
 *
 * Маппинг:
 *   - `RoomType_tenantId_code_active_key` (target: ['tenantId','code'])
 *       → `code: errors.roomType.codeTaken`
 *   - любой другой target — пустой объект (form-level fallback).
 */
export function mapP2002ToRoomTypeFieldErrors(
  err: Prisma.PrismaClientKnownRequestError,
): RoomTypeFieldErrors {
  if (err.code !== "P2002") {
    return {};
  }
  const rawTarget = err.meta?.target;
  const targets: readonly string[] = Array.isArray(rawTarget)
    ? rawTarget.filter((v): v is string => typeof v === "string")
    : typeof rawTarget === "string"
      ? [rawTarget]
      : [];

  const fieldErrors: RoomTypeFieldErrors = {};

  // Партициальный unique-индекс на (tenantId, code) среди active rows.
  // Имя индекса в meta.target Prisma не возвращает — только список колонок.
  if (targets.includes("code")) {
    fieldErrors.code = "errors.roomType.codeTaken";
  }

  return fieldErrors;
}
