# `@hotel-pms/db`

Пакет, который держит Prisma-схему, миграции и низкоуровневый клиент
PostgreSQL для Hotel PMS.

## Состав

- `prisma/schema.prisma` — полная Prisma-схема всех доменных моделей
  (Tenant, User, Invitation, SubscriptionPlan, RoomType, RoomTypeTranslation,
  Room, RatePlan, Guest, Reservation, ReservationChangeLog, Folio, Charge,
  Payment, HousekeepingStatusHistory, AuditLog, EmailOutbox,
  BackupSnapshotMeta, RateLimitBucket, LoginAttempt, IdempotencyKey)
  с включённым preview-feature `postgresqlExtensions` и подключённым
  расширением `btree_gist`. Источник истины — `design.md` §5.
- `src/client.ts` — singleton `PrismaClient` с защитой от
  множественных экземпляров в dev-режиме (HMR). Подключается как
  `neondb_owner` (BYPASSRLS) и подходит для миграций / сидеров /
  глобальных таблиц.
- `src/tenant-context.ts` — реализация tenant-extension (задача 2.1):
  `withTenant(tenantId, callback)` оборачивает запросы в транзакцию,
  выполняет `SET LOCAL ROLE app_user` и `SET LOCAL app.current_tenant_id`
  и пробрасывает Prisma-`tx` в callback. Также экспортирует
  `tenantStorage` (`AsyncLocalStorage`) для проброса tenantId через
  Server Actions / Server Components без prop-drilling — её заполняет
  Tenant_Resolver middleware (задача 2.2).
- `src/index.ts` — barrel-экспорт пакета. Доменный код импортирует
  `prisma`, `withTenant`, `tenantStorage`, `Prisma` отсюда и НИЧЕГО
  не импортирует напрямую из `@prisma/client`.
- `.env.example` — шаблон `DATABASE_URL`.

## Что НЕ в Prisma-схеме (отдельные миграции)

Prisma не умеет генерировать ряд PostgreSQL-уровневых конструкций,
поэтому они добавляются отдельными SQL-миграциями поверх структуры:

- `EXCLUDE USING gist` для запрета overlap Reservation на одном Room
  в активных статусах — задача 1.3.
- Partial unique indexes (Room.number, RoomType.code среди активных,
  Invitation pending) — задача 1.4.
- Append-only trigger `audit_log_immutable` — задача 1.5.
- Trigger `folio_assert_writable` (запрет writes в CLOSED/CLOSED_FINAL
  Folio) — задача 1.6.
- RLS политики `tenant_id = current_setting('app.current_tenant_id')::uuid`
  — задача 1.7.
- Партицирование AuditLog по месяцам — задача 1.8.
- Дополнительные индексы для Booking_Grid и отчётов — задача 1.9.

## Custom SQL invariants

Список БД-уровневых ограничений, которых нет в `schema.prisma` и которые
нужно учитывать при отладке (`23P01` / `23505` / `42501` ошибок):

- `Reservation_no_overlap` (`EXCLUDE USING gist`, миграция
  `20260524060000_exclude_constraints`) — для активных бронирований
  (`status IN ('BOOKED','CHECKED_IN','PROVISIONAL')`) одного тенанта
  и одной комнаты `daterange(checkInDate, checkOutDate, '[)')` не должны
  пересекаться. Нарушение → SQLSTATE `23P01` (`exclusion_violation`),
  Prisma пробрасывает как `PrismaClientKnownRequestError`/`Unknown`
  с упоминанием `reservation_no_overlap` в сообщении (Req 5.4, 5.9, 5.14,
  17.8, 17.14).
- `Room_tenantId_number_active_key` (partial unique index, миграция
  `20260524070000_partial_unique_indexes`) — `(tenantId, number) WHERE
deletedAt IS NULL`. Уникальность номера комнаты в пределах тенанта
  только среди активных записей. Soft-deleted дубль допустим. Нарушение
  → SQLSTATE `23505`, Prisma → `P2002` с
  `target=["tenantId","number"]`, modelName `Room` (Req 3.7, 23).
- `RoomType_tenantId_code_active_key` (partial unique index, та же
  миграция) — `(tenantId, code) WHERE deletedAt IS NULL`. Уникальность
  кода категории в пределах тенанта среди активных записей. Нарушение
  → `23505`/`P2002`, modelName `RoomType` (Req 3.3, 23).
- `Invitation_tenantId_email_pending_key` (partial unique index, та же
  миграция) — `(tenantId, email) WHERE status = 'PENDING'`. Только одно
  активное приглашение на email в пределах тенанта; повторно после
  `REVOKED`/`EXPIRED`/`ACCEPTED` создание нового PENDING допустимо.
  Нарушение → `23505`/`P2002`, modelName `Invitation` (Req 19.14).
- `Tenant_slug_key` (стандартный unique из init-миграции) — глобальная
  уникальность slug тенанта (Req 1.5).
- **RLS-политики** на 12 tenant-scoped таблицах (миграция
  `20260524100000_rls`): `RoomType`, `Room`, `HousekeepingStatusHistory`,
  `RatePlan`, `Guest`, `Reservation`, `ReservationChangeLog`, `Folio`,
  `Charge`, `Payment`, `EmailOutbox`, `Invitation`. Включены
  `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` + политика
  `tenant_isolation_policy`:
  ```sql
  USING ("tenantId" = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
  ```
  Поскольку Neon `neondb_owner` имеет `BYPASSRLS`, миграция дополнительно
  создаёт роль `app_user` (`NOLOGIN NOBYPASSRLS`) с `GRANT SELECT/INSERT/UPDATE/DELETE`
  на все таблицы. Приложение в каждой транзакции выполняет:
  ```sql
  SET LOCAL ROLE app_user;
  SET LOCAL app.current_tenant_id = '<tenant-uuid>';
  ```
  до Prisma-запросов. Без этого `SELECT` возвращает 0 строк, `INSERT` с
  `tenantId ≠ current_setting` отвергается с SQLSTATE `42501`. Миграции
  и сидеры выполняются под `neondb_owner` и не затронуты RLS. Подробнее —
  Req 1.6, 1.8, 1.9, 1.10. Реализация Prisma-extension со `SET LOCAL` —
  задача 2.1.

## Скрипты

| Скрипт                                       | Что делает                                                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @hotel-pms/db validate`       | `prisma validate` — проверяет синтаксис схемы. БД не нужна, но `DATABASE_URL` обязан быть в env (Prisma читает его при парсинге `datasource`). |
| `pnpm --filter @hotel-pms/db format`         | `prisma format` — форматирует `schema.prisma`.                                                                                                 |
| `pnpm --filter @hotel-pms/db generate`       | `prisma generate` — собирает типизированный клиент в `node_modules/@prisma/client`.                                                            |
| `pnpm --filter @hotel-pms/db migrate:dev`    | `prisma migrate dev`. **Требует живую PostgreSQL** по `DATABASE_URL`.                                                                          |
| `pnpm --filter @hotel-pms/db migrate:deploy` | `prisma migrate deploy`. Production.                                                                                                           |
| `pnpm --filter @hotel-pms/db studio`         | `prisma studio`. Требует живую БД.                                                                                                             |

Любая команда `prisma *` падает с `P1012 Environment variable not found:
DATABASE_URL`, если переменная не установлена. Для локального запуска
скопируйте `.env.example` в `packages/db/.env`, либо экспортируйте
`DATABASE_URL` в текущей сессии. CI должен прокидывать её как secret.

## Tenant context (задача 2.1)

`src/tenant-context.ts` экспортирует каноническую точку входа для
всех tenant-scoped запросов:

```ts
import { withTenant } from "@hotel-pms/db";

export async function listRooms(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    return tx.room.findMany({ where: { deletedAt: null } });
  });
}
```

Внутри `withTenant`:

1. Открывается Prisma `$transaction`.
2. Выполняется `SET LOCAL ROLE app_user` (NOBYPASSRLS).
3. Выполняется `SET LOCAL app.current_tenant_id = '<uuid>'`.
4. Callback получает `tx` (`Prisma.TransactionClient`); каждый запрос
   на нём подчиняется RLS: чужие тенанты не видны на чтение,
   `INSERT/UPDATE` с чужим `tenantId` отвергается с SQLSTATE 42501.

При выходе из транзакции `SET LOCAL` сбрасывается автоматически —
никакого «протекания» tenant-context за пределы блока.

`tenantId` валидируется регулярным выражением UUID до того, как
попасть в SQL (`SET LOCAL` не поддерживает bind-параметры; кавычки
ставим вручную, инъекция исключена форматной проверкой).

Дополнительно:

- `tenantStorage` — `AsyncLocalStorage<{ tenantId }>`. Tenant_Resolver
  middleware (задача 2.2) будет оборачивать каждый запрос в
  `tenantStorage.run({ tenantId }, ...)`, чтобы Server Actions /
  Server Components могли читать текущий `tenantId` без явной передачи.
- `getCurrentTenantId(): string | null` — чтение текущего тенанта из
  AsyncLocalStorage. Вне `tenantStorage.run` возвращает `null`.
- `assertTenantId(tenantId)` — формальная UUID-проверка, которую можно
  переиспользовать в Zod-схемах и Server Actions.

Когда `withTenant` НЕ нужен:

- миграции и сидеры — выполняются под `neondb_owner` (BYPASSRLS);
- глобальные таблицы (Tenant, SubscriptionPlan, BackupSnapshotMeta,
  IdempotencyKey, pg-boss internals, NextAuth session/account) —
  RLS на них не включён; используйте `prisma` напрямую;
- админ-маршруты `/admin/*` для SUPER_ADMIN, работающие глобально.

Прямой `prisma` без `withTenant` для tenant-scoped таблиц подключается
как `neondb_owner` (BYPASSRLS) и видит ВСЕ строки всех тенантов.
Это сознательно: миграциям и сидерам это нужно. Доменный код ОБЯЗАН
ходить через `withTenant`, иначе RLS-изоляция не активна.

## Acceptance задачи 1.1

```bash
$env:DATABASE_URL = "postgresql://user:password@localhost:5432/hotel_pms?schema=public"
pnpm --filter @hotel-pms/db format
pnpm --filter @hotel-pms/db validate
# → The schema at prisma\schema.prisma is valid 🚀
pnpm --filter @hotel-pms/db generate
# → ✔ Generated Prisma Client (v5.22.0)
```

Ни `prisma validate`, ни `prisma generate` не делают сетевых запросов
к БД, поэтому достаточно валидной формы строки подключения.

При наличии PostgreSQL с расширением `btree_gist` следующая задача (1.2)
выполнит:

```bash
cp packages/db/.env.example packages/db/.env
# отредактировать DATABASE_URL под свой инстанс
pnpm --filter @hotel-pms/db migrate:dev --name init
```

— и Prisma создаст первую миграцию `0001_init` с таблицами этой схемы.
