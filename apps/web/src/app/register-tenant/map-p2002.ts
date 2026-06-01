/**
 * Hotel PMS — преобразование `Prisma P2002` (unique violation) в
 * `RegisterTenantFieldErrors` (task 2.9).
 *
 * Чистый модуль БЕЗ директивы `"use server"`: его экспорт — обычная
 * (не async) функция, и держать его в одном файле с Server Action
 * нельзя — Next.js требует, чтобы любой экспорт из `"use server"`-
 * модуля был async-функцией. Вынесение в отдельный модуль также
 * упрощает unit-тестирование маппера без поднятия Prisma.
 *
 * Защищает от гонки pre-check ↔ insert в `registerTenantAction`:
 * если за время между `findUnique` (slug/email) и `tx.tenant.create`
 * другой запрос успел занять то же значение, Postgres вернёт
 * unique violation на индексе `Tenant_slug_key` или
 * `User_email_tenantId_key`, и мы трактуем это так же, как pre-check
 * (Req 1.6, 11.3).
 */

import type { Prisma } from "@hotel-pms/db";

import type { RegisterTenantFieldErrors } from "./validation";

/**
 * Маппер `Prisma.PrismaClientKnownRequestError(P2002)` →
 * `RegisterTenantFieldErrors`.
 *
 * `meta.target` — официальное поле Prisma для P2002, содержит
 * `string[]` имён колонок нарушенного unique-индекса. В разных
 * драйверах оно может приходить как одиночная строка — нормализуем
 * к массиву. Если индекс не наш (теоретически — будущая чужая
 * unique-constraint), возвращаем пустой объект, и вызывающий код
 * рендерит общий `errors.tenant.unknown`.
 *
 * Маппинг:
 *   - `Tenant_slug_key`            (target: ['slug'])               → hotelSlug.slugTaken
 *   - `User_email_tenantId_key`    (target: ['email','tenantId'])    → ownerEmail.emailTaken
 */
export function mapP2002ToFieldErrors(
  err: Prisma.PrismaClientKnownRequestError,
): RegisterTenantFieldErrors {
  if (err.code !== "P2002") {
    return {};
  }
  const rawTarget = err.meta?.target;
  const targets: readonly string[] = Array.isArray(rawTarget)
    ? rawTarget.filter((v): v is string => typeof v === "string")
    : typeof rawTarget === "string"
      ? [rawTarget]
      : [];

  const fieldErrors: RegisterTenantFieldErrors = {};
  if (targets.includes("slug")) {
    fieldErrors.hotelSlug = "errors.tenant.slugTaken";
  }
  if (targets.includes("email")) {
    fieldErrors.ownerEmail = "errors.tenant.emailTaken";
  }
  return fieldErrors;
}
