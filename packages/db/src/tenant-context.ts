/**
 * Hotel PMS — tenant context (task 2.1).
 *
 * Реализация защитного слоя над Prisma, обеспечивающего корректную
 * работу PostgreSQL Row-Level Security на tenant-scoped таблицах.
 *
 * См. `design.md` §4.2–4.3 и Req 1.6, 1.9, 1.10.
 *
 * RLS-миграция (`20260524100000_rls`) включает на 12 tenant-scoped
 * таблицах политику
 *
 *   "tenantId" = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
 *
 * и создаёт роль `app_user` (NOLOGIN, NOBYPASSRLS) с GRANT DML. Чтобы
 * Prisma-запросы реально подчинялись RLS:
 *
 *   1. на каждую транзакцию выполняется `SET LOCAL ROLE app_user`
 *      (иначе запросы идут как `neondb_owner` с BYPASSRLS и видят всё);
 *   2. в той же транзакции — `SET LOCAL app.current_tenant_id = '<uuid>'`
 *      (без него `current_setting` пустой, политика возвращает FALSE,
 *      `SELECT` возвращает 0 строк, `INSERT/UPDATE` падает с 42501).
 *
 * Каноническая точка входа — `withTenant(tenantId, async (tx) => …)`.
 * Этот файл также экспортирует `tenantStorage` (`AsyncLocalStorage`),
 * который Tenant_Resolver middleware (задача 2.2) будет использовать
 * для проброса tenantId в Server Actions и Server Components без
 * prop-drilling.
 *
 * ВАЖНО.
 *   - tenantId должен быть валидным UUID. `SET LOCAL` не принимает
 *     bind-параметры, поэтому значение интерполируется в SQL — мы
 *     заранее проверяем формат через `assertTenantId`, чтобы исключить
 *     SQL-инъекцию.
 *   - Миграции и сидеры выполняются под `neondb_owner` (BYPASSRLS),
 *     `withTenant` для них не нужен.
 *   - Глобальные таблицы (Tenant, SubscriptionPlan, BackupSnapshotMeta,
 *     IdempotencyKey, pg-boss) RLS не подчинены — для них используется
 *     обычный `prisma` без `withTenant`.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "@prisma/client";

import { prisma } from "./client.js";

/** Канонический UUID v4 (или любой иной с тем же 8-4-4-4-12 hex layout). */
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Тип Prisma-транзакции, которую `withTenant` пробрасывает в callback.
 * Это всё та же `Prisma.TransactionClient`, но мы используем тип-алиас,
 * чтобы доменный код не импортировал типы Prisma напрямую и чтобы
 * случайно нельзя было открыть вложенную транзакцию (`$transaction`)
 * или сменить роль через `$extends` внутри уже tenant-scoped блока.
 */
export type TenantPrismaTransaction = Omit<
  Prisma.TransactionClient,
  "$connect" | "$disconnect"
>;

export interface TenantContext {
  readonly tenantId: string;
}

/**
 * Async-local storage для текущего тенанта. Заполняется Tenant_Resolver
 * middleware (`apps/web/src/middleware.ts`, задача 2.2):
 *
 *   tenantStorage.run({ tenantId }, () => …handler…);
 *
 * Внутри Server Actions / Server Components вызов `getCurrentTenantId()`
 * возвращает текущий tenantId без явной передачи через аргументы.
 *
 * ВАЖНО: само наличие записи в storage НЕ выставляет RLS-контекст в БД.
 * Каждый tenant-scoped запрос обязан идти через `withTenant(...)`.
 */
export const tenantStorage = new AsyncLocalStorage<TenantContext>();

/**
 * Прочитать текущий tenantId из AsyncLocalStorage. Возвращает `null`,
 * если контекст не установлен (например, на маршруте `/admin/*` или
 * в фоновом воркере, который сам решает, под каким тенантом работать).
 */
export function getCurrentTenantId(): string | null {
  return tenantStorage.getStore()?.tenantId ?? null;
}

/**
 * Бросить, если `tenantId` не похож на UUID. Используется ДО любого
 * SQL-интерполирования значения в `SET LOCAL`, чтобы исключить инъекцию.
 */
export function assertTenantId(tenantId: string): asserts tenantId is string {
  if (typeof tenantId !== "string" || !UUID_REGEX.test(tenantId)) {
    throw new Error(
      `[tenant-context] Invalid tenantId: expected UUID, got ${JSON.stringify(
        tenantId,
      )}`,
    );
  }
}

/**
 * Запустить `callback` в транзакции Prisma с применённым tenant-context.
 *
 *   withTenant(tenantId, async (tx) => {
 *     return tx.reservation.findMany();   // RLS активен
 *   });
 *
 * Внутри callback все запросы идут под ролью `app_user` (NOBYPASSRLS),
 * и политика `tenantId = current_setting('app.current_tenant_id')::uuid`
 * фильтрует строки. Запросы по чужому `tenantId` возвращают 0 строк;
 * `INSERT/UPDATE` с чужим `tenantId` падает с SQLSTATE 42501.
 *
 * При выходе из транзакции (commit или rollback) `SET LOCAL` сбрасывается
 * автоматически, поэтому никакого «протекания» tenant-context за пределы
 * этой функции не происходит.
 */
export async function withTenant<T>(
  tenantId: string,
  callback: (tx: TenantPrismaTransaction) => Promise<T>,
): Promise<T> {
  assertTenantId(tenantId);

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // 1. Переключаемся на роль приложения (NOBYPASSRLS).
    //    Без этого запросы идут как `neondb_owner` с BYPASSRLS и
    //    игнорируют политики.
    await tx.$executeRawUnsafe("SET LOCAL ROLE app_user");

    // 2. Устанавливаем tenant-context. `SET LOCAL` не принимает bind-
    //    параметров, поэтому интерполируем валидированный UUID. Кавычки
    //    одинарные, а `assertTenantId` гарантирует, что в строке только
    //    [0-9a-f-] — инъекция невозможна.
    await tx.$executeRawUnsafe(
      `SET LOCAL app.current_tenant_id = '${tenantId}'`,
    );

    return callback(tx as TenantPrismaTransaction);
  });
}
