import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { prisma } from "@hotel-pms/db";

/**
 * Hotel PMS — server-side Tenant_Resolver helper (task 2.2).
 *
 * Принцип работы:
 *
 *   1. Edge-middleware (`apps/web/src/middleware.ts`) парсит `hotelSlug`
 *      из URL и кладёт его в заголовок `x-tenant-slug`.
 *   2. Server Component / Server Action вызывает `resolveTenant()`,
 *      который читает этот заголовок, ищет Tenant в БД и возвращает
 *      набор безопасных к экспорту полей.
 *   3. Если slug отсутствует или не найден в БД — `notFound()`. Это
 *      рендерит ближайший `not-found.tsx` без какой-либо информации
 *      о существовании других тенантов (Req 1.2).
 *
 * Запрос Tenant'а идёт через глобальный `prisma` (роль `neondb_owner`),
 * поскольку таблица `Tenant` глобальная (RLS на ней выключен — она
 * не tenant-scoped, см. design.md §4.4). После того как `tenantId`
 * получен, доменные запросы должны выполняться через
 * `withTenant(tenant.id, async (tx) => ...)` — это активирует RLS.
 *
 * `cache(...)` (React Server Components) гарантирует, что многократные
 * вызовы `resolveTenant()` в пределах одного запроса (layout + page +
 * вложенные RSC) обращаются к Prisma ровно один раз.
 */

/**
 * Имя заголовка, в котором middleware передаёт slug. Строго должно
 * совпадать с константой в `apps/web/src/middleware.ts`.
 */
const TENANT_SLUG_HEADER = "x-tenant-slug";

/**
 * Безопасный набор полей Tenant, которые разрешено отдавать в RSC.
 * `contactEmail`, `contactPhone` и платёжные данные сюда не попадают.
 */
export interface ResolvedTenant {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly timezone: string;
  readonly defaultLocale: "ru" | "kk" | "en";
  readonly bookingEngineEnabled: boolean;
}

/**
 * Резолвит текущий тенант по `x-tenant-slug` из заголовков запроса.
 *
 * - Если заголовок отсутствует → `notFound()` (slug либо не выставлен
 *   middleware, либо удалён прокси — в любом случае это не tenant-маршрут).
 * - Если slug не найден в БД → `notFound()`. Никакой информации о
 *   соседних тенантах в ответе нет (Req 1.2).
 *
 * Использование в layout:
 *
 *   export default async function HotelLayout({ children }) {
 *     const tenant = await resolveTenant();
 *     return <TenantProvider tenant={tenant}>{children}</TenantProvider>;
 *   }
 *
 * Использование в Server Action:
 *
 *   export async function createReservation(input: CreateReservationInput) {
 *     const tenant = await resolveTenant();
 *     return withTenant(tenant.id, async (tx) => { ... });
 *   }
 */
export const resolveTenant = cache(async (): Promise<ResolvedTenant> => {
  const slug = headers().get(TENANT_SLUG_HEADER);
  if (!slug) {
    notFound();
  }

  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      timezone: true,
      defaultLocale: true,
      bookingEngineEnabled: true,
    },
  });

  if (!tenant) {
    notFound();
  }

  return tenant;
});
