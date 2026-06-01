/**
 * Hotel PMS — Prisma client singleton.
 *
 * Singleton-обёртка над `PrismaClient`, чтобы в dev-режиме горячая
 * перезагрузка Next.js не плодила новых клиентов и не выедала пул
 * соединений. В production создаётся один экземпляр на процесс.
 *
 * Multi-tenancy.
 *   Этот singleton подключается к БД как роль `neondb_owner` (BYPASSRLS),
 *   поэтому его прямой Prisma-API виден ВСЕМИ rows — пригоден только
 *   для миграций, сидов, глобальных таблиц (Tenant, SubscriptionPlan,
 *   pg-boss internals и т.п.).
 *
 *   Для tenant-scoped запросов используйте `withTenant(tenantId, callback)`
 *   из `./tenant-context`. Эта обёртка открывает транзакцию, выполняет
 *
 *     SET LOCAL ROLE app_user;
 *     SET LOCAL app.current_tenant_id = '<uuid>';
 *
 *   и пробрасывает Prisma-`tx` в callback. Внутри callback РЛС применяется
 *   к каждому запросу: чужие тенанты не видны на чтение, попытка вставить
 *   запись с чужим `tenantId` отвергается с SQLSTATE 42501 (Req 1.6, 1.9, 1.10).
 */

import { PrismaClient } from "@prisma/client";

declare global {
  // Глобальная подпись для dev-режима (HMR в Next.js).
  // eslint-disable-next-line no-var
  var __hotelPmsPrisma: PrismaClient | undefined;
}

const globalForPrisma = globalThis as unknown as {
  __hotelPmsPrisma?: PrismaClient;
};

export const prisma: PrismaClient =
  globalForPrisma.__hotelPmsPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__hotelPmsPrisma = prisma;
}

export type * from "@prisma/client";
export { Prisma } from "@prisma/client";
