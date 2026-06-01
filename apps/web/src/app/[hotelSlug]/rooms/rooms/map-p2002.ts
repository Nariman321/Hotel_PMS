/**
 * Hotel PMS — преобразование `Prisma P2002` (unique violation) в
 * `RoomFieldErrors` (task 3.2).
 *
 * Чистый модуль БЕЗ директивы `"use server"`. Любой не-async-экспорт из
 * `"use server"`-модуля Next.js 14 запрещает, поэтому маппер живёт
 * отдельным файлом — его удобно покрыть unit-тестами без подъёма
 * Prisma.
 *
 * Назначение: defense-in-depth поверх pre-check'а уникальности `number`.
 * Между `findFirst({ number, deletedAt: null })` и `tx.room.create()`
 * другой запрос может успеть занять тот же номер в том же тенанте; в
 * этом случае Postgres вернёт unique violation на индексе
 * `Room_tenantId_number_active_key` (см. миграцию
 * `0002_partial_unique_indexes`), и мы трактуем его так же, как
 * pre-check, — `number: errors.room.numberTaken` (Req 3.7).
 */

import type { Prisma } from "@hotel-pms/db";

import type { RoomFieldErrors } from "./validation";

/**
 * Маппер `Prisma.PrismaClientKnownRequestError(P2002)` →
 * `RoomFieldErrors`.
 *
 * `meta.target` для P2002 — `string[]` имён колонок нарушенного индекса.
 * Некоторые сборки Prisma возвращают строку вместо массива —
 * нормализуем оба формата к `string[]`. Если индекс не наш (теоретически
 * — будущая чужая unique-constraint), возвращаем пустой объект, и
 * вызывающий код рендерит общий `errors.room.unknown`.
 *
 * Маппинг:
 *   - `Room_tenantId_number_active_key` (target: ['tenantId','number'])
 *       → `number: errors.room.numberTaken`
 *   - любой другой target — пустой объект (form-level fallback).
 */
export function mapP2002ToRoomFieldErrors(
  err: Prisma.PrismaClientKnownRequestError,
): RoomFieldErrors {
  if (err.code !== "P2002") {
    return {};
  }
  const rawTarget = err.meta?.target;
  const targets: readonly string[] = Array.isArray(rawTarget)
    ? rawTarget.filter((v): v is string => typeof v === "string")
    : typeof rawTarget === "string"
      ? [rawTarget]
      : [];

  const fieldErrors: RoomFieldErrors = {};

  // Партициальный unique-индекс на (tenantId, number) среди active rows.
  // Имя индекса в meta.target Prisma не возвращает — только список
  // колонок. Совпадения только по `tenantId` нет: в Prisma payload
  // приходит full-target — для этого индекса это `['tenantId','number']`.
  if (targets.includes("number")) {
    fieldErrors.number = "errors.room.numberTaken";
  }

  return fieldErrors;
}
