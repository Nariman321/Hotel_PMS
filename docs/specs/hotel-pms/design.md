# Design Document — Hotel PMS

## Overview

Hotel PMS — многоарендная (multi-tenant) SaaS-система управления отелем, проектируемая под рынок Республики Казахстан как локальная альтернатива Servio, Exely и Opera PMS. Архитектурно это монолитное Next.js 14 (App Router) приложение поверх единой PostgreSQL базы с разделением данных по `tenant_id` и принудительной изоляцией через Row-Level Security; критические инварианты (запрет пересечений Reservation, append-only AuditLog, уникальность slug/номера комнаты) переносятся в БД через PostgreSQL `EXCLUDE USING gist`, partial unique indexes и триггеры. Бизнес-логика мутаций реализована как Server Actions и выполняется в одной транзакции с записью в `AuditLog` и `EmailOutbox` (outbox pattern), чтобы гарантировать аудит-or-rollback и email-or-rollback. Фоновые задачи (отправка писем, авто-экспирация PROVISIONAL, анонимизация PII, верификация бэкапов) обрабатываются `pg-boss` поверх той же PostgreSQL — без Redis в v1, чтобы упростить операцию. Резервное копирование опирается на managed PostgreSQL PITR плюс ежедневный logical dump в S3-совместимое хранилище с SHA-256 и AES-256.

---

## Steering and Standards Alignment

### 2.1 Технологический стек (locked from Introduction Requirement)

| Слой            | Решение                                         | Обоснование                                                     |
| --------------- | ----------------------------------------------- | --------------------------------------------------------------- |
| UI Framework    | Next.js 14 App Router, RSC + Server Actions     | Зафиксировано в Requirement Introduction                        |
| Язык            | TypeScript (strict)                             | Зафиксировано в Requirement Introduction                        |
| Стили           | Tailwind CSS + shadcn/ui (Radix primitives)     | Requirement 14.1                                                |
| ORM             | Prisma                                          | Зафиксировано в Requirement Introduction                        |
| БД              | PostgreSQL 15+ (managed: Neon / Supabase / RDS) | Поддержка `btree_gist`, RLS, PITR                               |
| Auth            | NextAuth.js v5 (Auth.js)                        | Зафиксировано в Requirement Introduction                        |
| i18n            | `next-intl`                                     | App Router-native, Requirement 12                               |
| Background jobs | `pg-boss`                                       | Без Redis — совмещаем worker и БД в managed PG                  |
| Email           | Resend (primary) + SMTP fallback                | Requirement 19                                                  |
| Bot challenge   | Cloudflare Turnstile                            | Requirement 17.32                                               |
| Dates           | `date-fns` + `date-fns-tz`                      | UTC хранение, Asia/Almaty отображение (Requirement 12.10–12.11) |
| Money           | `Decimal.js` / `Prisma.Decimal`                 | Requirement 8 (Decimal(15,2), banker's rounding)                |

### 2.2 Security & Multi-tenancy by default

- Каждая доменная таблица содержит `tenant_id UUID NOT NULL`.
- Каждый Server Action / Route Handler начинается с резолва тенанта по URL и установки `app.current_tenant_id` в Postgres через `SET LOCAL` в той же транзакции.
- Включён PostgreSQL RLS на всех tenant-scoped таблицах. Это defense-in-depth: даже если приложение забудет добавить `WHERE tenant_id = ?`, БД отклонит чужие строки.
- Все мутации идут только через Server Actions; никаких клиентских прямых API-ключей.

### 2.3 WCAG 2.1 AA (Requirement 14.10–14.13)

- Контраст ≥ 4.5:1 для текста, ≥ 3:1 для крупного текста и значимых control'ов — фиксируется в Tailwind палитре и проверяется автоматически через `axe-core` в CI.
- Полная клавиатурная навигация — обеспечивается выбором Radix UI primitives.
- `prefers-reduced-motion: reduce` — глобальный CSS guard на анимации длительностью > 80 мс.
- `aria-label` / `alt` обязательны для всех iconButton.

### 2.4 Performance budgets

| Метрика                                     | Порог               | Источник  |
| ------------------------------------------- | ------------------- | --------- |
| LCP (защищённые страницы PMS)               | ≤ 2.5 s             | Req 14.8  |
| LCP (Booking_Engine hosted)                 | ≤ 2.5 s             | Req 17.18 |
| INP (PMS)                                   | ≤ 200 ms            | Req 14.9  |
| Booking_Grid initial render ≤ 1000 ячеек    | ≤ 1 s               | Req 4.11  |
| Booking_Grid initial render 1001–5000 ячеек | ≤ 2.5 s             | Req 4.12  |
| API p95 — Booking_Grid (14 дней)            | ≤ 500 ms            | Req 22.2  |
| API p95 — создание Reservation              | ≤ 1 s               | Req 22.3  |
| API p95 — Booking_Engine search             | ≤ 300 ms            | Req 22.4  |
| API p95 — Booking_Engine submit             | ≤ 800 ms            | Req 22.5  |
| API p95 — оплата / ad-hoc charge            | ≤ 700 ms            | Req 22.6  |
| Throughput                                  | ≥ 50 RPS на тенанта | Req 22.7  |
| Concurrent tenants                          | ≥ 1000              | Req 22.8  |

---

## Architecture

### High-Level Architecture

```mermaid
graph TB
    subgraph Client
        Browser[Browser - Staff PMS]
        GuestBrowser[Browser - Guest]
        EmbedHost[Hotel Website with Widget]
    end

    subgraph Edge["Vercel Edge / CDN"]
        Edge1[Static Assets]
        EdgeMW[Next.js Middleware<br/>Tenant_Resolver + Auth Guard]
    end

    subgraph App["Next.js App Router (Node runtime)"]
        TenantApp["/{hotelSlug}/* RSC<br/>(Auth-guarded)"]
        AdminApp["/admin/* RSC<br/>(SUPER_ADMIN)"]
        PublicApp["/(public)/book/[hotelSlug]/*<br/>(Booking_Engine)"]
        ServerActions[Server Actions<br/>Mutations]
        AuthAPI[NextAuth API routes]
    end

    subgraph Workers["apps/workers (Node process)"]
        WEmail[email-send]
        WExpire[provisional-expire]
        WAnon[pii-anonymize]
        WBackup[backup-verify]
        WAudit[audit-archive]
    end

    subgraph DB["Managed PostgreSQL"]
        PG[(Postgres 15+<br/>btree_gist, RLS,<br/>EXCLUDE USING gist)]
        PGBoss[(pg-boss schema)]
    end

    subgraph External["External Services"]
        Resend[Resend API<br/>+ SMTP fallback]
        Turnstile[Cloudflare Turnstile]
        S3[S3-compatible<br/>Backup Storage]
    end

    Browser --> Edge1
    Browser --> EdgeMW
    GuestBrowser --> EdgeMW
    EmbedHost -->|iframe| EdgeMW

    EdgeMW --> TenantApp
    EdgeMW --> AdminApp
    EdgeMW --> PublicApp
    EdgeMW --> AuthAPI

    TenantApp --> ServerActions
    AdminApp --> ServerActions
    PublicApp --> ServerActions
    ServerActions --> PG
    TenantApp -->|Direct Prisma read| PG

    PublicApp -->|verify| Turnstile

    ServerActions -->|enqueue jobs in same TX| PGBoss
    Workers --> PGBoss
    Workers --> PG
    WEmail --> Resend

    PG -->|PITR + daily dump| S3
    WBackup --> S3
```

### 3.1 Развёртывание

- `apps/web` — Next.js App Router, Vercel или Node-host. Один процесс на инстанс, горизонтальное масштабирование stateless.
- `apps/workers` — отдельный Node-процесс из того же монорепо. Подключается к той же managed PostgreSQL, использует `pg-boss` для очередей. Развёртывается на Fly.io / Railway / любом Node-host с автоперезапуском (можно на Vercel Cron + Functions, но pg-boss требует длительного процесса).
- `packages/db` — Prisma schema, миграции и низкоуровневые helpers (`withTenantContext`).
- `packages/shared` — типы, Zod-схемы, форматирование денег и дат.

---

### Multi-tenancy Strategy (Requirement 1)

### 4.1 Модель изоляции

**Single shared DB, single schema, `tenant_id UUID` на каждой доменной таблице.** Это:

- Дёшево в эксплуатации (один backup, один pool, одна миграция).
- Хорошо масштабируется до тысяч тенантов (Req 22.8 — ≥ 1000 одновременных тенантов).
- Требует строгой защиты от cross-tenant утечек — поэтому RLS обязательно.

Альтернативу «schema-per-tenant» отклоняем: миграции на 1000 schema'х болезненны, connection pool захлёбывается на `search_path` switching.

### 4.2 Tenant_Resolver (Next.js middleware)

```ts
// apps/web/src/middleware.ts
export async function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const pathParts = url.pathname.split("/").filter(Boolean);
  const slug = pathParts[0]; // /{hotelSlug}/...

  if (RESERVED_PATHS.has(slug)) return NextResponse.next();

  const tenant = await resolveTenantBySlug(slug); // cache: 60s
  if (!tenant) return notFoundResponse(); // Req 1.2

  const res = NextResponse.next();
  res.headers.set("x-tenant-id", tenant.id);
  res.headers.set("x-tenant-slug", tenant.slug);
  return res;
}
```

В каждом Server Action / RSC до первого Prisma-запроса вызывается `withTenantContext(tenantId, async () => { ... })`, который через Prisma extension выполняет `SET LOCAL app.current_tenant_id = '...'` на той же DB-сессии:

```ts
export const tenantExtension = Prisma.defineExtension({
  name: "tenantContext",
  query: {
    $allModels: {
      async $allOperations({ args, query, operation }) {
        // Не делаем для глобальных таблиц
        if (await isInsideTransaction()) return query(args);
        return prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(
            `SET LOCAL app.current_tenant_id = '${currentTenantId()}'`,
          );
          return query(args);
        });
      },
    },
  },
});
```

В реальной реализации обёртка `withTenantContext` запускает Prisma `$transaction` вручную с `SET LOCAL` первым запросом и пробрасывает `tx` в callback (см. Concurrency & atomicity).

### 4.3 PostgreSQL Row-Level Security

RLS включается на каждой tenant-scoped таблице. Пример SQL для `Reservation`:

```sql
ALTER TABLE "Reservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Reservation" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "Reservation"
  USING (tenant_id = current_setting('app.current_tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true)::uuid);
```

`USING` — фильтр на чтение/UPDATE/DELETE. `WITH CHECK` — проверка на INSERT/UPDATE: `tenant_id` записи должен совпадать с `app.current_tenant_id` (закрывает Req 1.10). Если `app.current_tenant_id` не установлен, `current_setting(..., true)` возвращает NULL, и запрос отклоняется → Req 1.9.

### 4.4 Tenant-scoped vs Global таблицы

**Tenant-scoped (RLS включена):** Reservation, ReservationChangeLog, Room, RoomType, RatePlan, Guest, Folio, Charge, Payment, HousekeepingStatusHistory, EmailOutbox, Invitation, ReservationConfirmationToken, AuditLog (с `tenant_id`), RateLimitBucket (по tenant), LoginAttempt (по tenant, см. ниже).

**Global (RLS выключена, только `SUPER_ADMIN` доступ через приложение):** Tenant, SubscriptionPlan, BackupSnapshotMeta, IdempotencyKey (общая), pg-boss internals, NextAuth session/account.

`User` — особый случай: пользователь привязан к ровно одному `tenant_id` (Req 2.4 + 2.6) либо к глобальной роли `SUPER_ADMIN` (тогда `tenant_id IS NULL`). RLS на `User` действует с особым предикатом: `tenant_id = current_tenant_id() OR role = 'SUPER_ADMIN'`.

---

## Data Models

### Database Schema

### 5.1 Prisma Schema

```prisma
// packages/db/schema.prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["postgresqlExtensions", "fullTextSearch"]
}

datasource db {
  provider   = "postgresql"
  url        = env("DATABASE_URL")
  extensions = [btree_gist, pgcrypto]
}

// =========================================
// Global tables
// =========================================

model Tenant {
  id              String    @id @default(uuid()) @db.Uuid
  slug            String    @unique
  name            String    @db.VarChar(120)
  timezone        String    @default("Asia/Almaty")
  defaultLocale   Locale    @default(ru)
  bookingEngineEnabled Boolean @default(false)
  subscriptionPlanId String? @db.Uuid
  subscriptionPlan SubscriptionPlan? @relation(fields: [subscriptionPlanId], references: [id])
  setupProgress   Json      @default("{\"HOTEL_PROFILE\":false,\"ROOM_TYPES\":false,\"ROOMS\":false,\"BASE_RATE_PLAN\":false,\"STAFF_USERS\":false}")
  contactEmail    String    @db.VarChar(254)
  contactPhone    String?   @db.VarChar(20)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  users           User[]
  rooms           Room[]
  roomTypes       RoomType[]
  reservations    Reservation[]
  guests          Guest[]
  ratePlans       RatePlan[]
  folios          Folio[]
  invitations     Invitation[]

  @@index([slug])
}

model SubscriptionPlan {
  id              String    @id @default(uuid()) @db.Uuid
  name            String    @db.VarChar(60)
  userLimit       Int
  roomLimit       Int
  monthlyPriceKzt Int       // целое число тенге (Req 11.4)
  isActive        Boolean   @default(true)
  tenants         Tenant[]
  createdAt       DateTime  @default(now())
}

model User {
  id            String    @id @default(uuid()) @db.Uuid
  tenantId      String?   @db.Uuid // NULL для SUPER_ADMIN
  tenant        Tenant?   @relation(fields: [tenantId], references: [id])
  email         String    @db.VarChar(254)
  passwordHash  String    @db.VarChar(72) // bcrypt cost 12
  role          Role
  fullName      String    @db.VarChar(200)
  preferredLocale Locale  @default(ru)
  preferredTheme  Theme   @default(system)
  isActive      Boolean   @default(true)
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  @@unique([email, tenantId]) // email уникален в пределах тенанта (Req 19.14)
  @@index([tenantId])
}

enum Role {
  SUPER_ADMIN
  HOTEL_OWNER
  RECEPTIONIST
  HOUSEKEEPER
}

enum Locale {
  ru
  kk
  en
}

enum Theme {
  light
  dark
  system
}

// =========================================
// Tenant-scoped: Rooms / RoomTypes
// =========================================

model RoomType {
  id              String    @id @default(uuid()) @db.Uuid
  tenantId        String    @db.Uuid
  tenant          Tenant    @relation(fields: [tenantId], references: [id])
  code            String    @db.VarChar(32) // [A-Z0-9_]{1,32}
  nameRu          String    @db.VarChar(100)
  nameKk          String?   @db.VarChar(100)
  nameEn          String?   @db.VarChar(100)
  descriptionRu   String?   @db.VarChar(500)
  descriptionKk   String?   @db.VarChar(500)
  descriptionEn   String?   @db.VarChar(500)
  baseCapacity    Int       // 1..10
  bedType         BedType
  deletedAt       DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  rooms           Room[]
  ratePlans       RatePlan[]

  @@index([tenantId])
  // partial unique constraint реализуем через миграцию (см. ниже)
}

enum BedType {
  SINGLE
  DOUBLE
  TWIN
  KING
  QUEEN
  BUNK
  SOFA
}

model Room {
  id                  String    @id @default(uuid()) @db.Uuid
  tenantId            String    @db.Uuid
  tenant              Tenant    @relation(fields: [tenantId], references: [id])
  number              String    @db.VarChar(10)
  roomTypeId          String    @db.Uuid
  roomType            RoomType  @relation(fields: [roomTypeId], references: [id])
  floor               Int       // -5..200
  housekeepingStatus  HousekeepingStatus @default(CLEAN)
  deletedAt           DateTime?
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt
  reservations        Reservation[]
  housekeepingHistory HousekeepingStatusHistory[]

  @@index([tenantId])
  @@index([tenantId, deletedAt])
}

enum HousekeepingStatus {
  CLEAN
  DIRTY
  INSPECTED
  OUT_OF_ORDER
}

model HousekeepingStatusHistory {
  id          String    @id @default(uuid()) @db.Uuid
  tenantId    String    @db.Uuid
  roomId      String    @db.Uuid
  room        Room      @relation(fields: [roomId], references: [id])
  fromStatus  HousekeepingStatus
  toStatus    HousekeepingStatus
  changedBy   String    @db.Uuid // user id или системное событие
  changedAt   DateTime  @default(now())

  @@index([tenantId, roomId, changedAt])
}

// =========================================
// Rate plans
// =========================================

model RatePlan {
  id            String    @id @default(uuid()) @db.Uuid
  tenantId      String    @db.Uuid
  tenant        Tenant    @relation(fields: [tenantId], references: [id])
  roomTypeId    String    @db.Uuid
  roomType      RoomType  @relation(fields: [roomTypeId], references: [id])
  name          String    @db.VarChar(120)
  validFrom     DateTime  @db.Date
  validTo       DateTime  @db.Date // включительно
  pricePerNight Decimal   @db.Decimal(15, 2) // KZT
  deletedAt     DateTime?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  @@index([tenantId, roomTypeId, validFrom, validTo])
}

// =========================================
// Guests & reservations
// =========================================

model Guest {
  id              String    @id @default(uuid()) @db.Uuid
  tenantId        String    @db.Uuid
  tenant          Tenant    @relation(fields: [tenantId], references: [id])
  lastName        String    @db.VarChar(100)
  firstName       String    @db.VarChar(100)
  middleName      String?   @db.VarChar(100)
  birthDate       DateTime  @db.Date
  documentType    String    @db.VarChar(32) // PASSPORT, ID_CARD, ...
  documentNumber  String    @db.VarChar(32)
  citizenship     String    @db.VarChar(80)
  phone           String?   @db.VarChar(20) // E.164 или NULL после анонимизации
  email           String?   @db.VarChar(254)
  isAnonymized    Boolean   @default(false)
  anonymizedAt    DateTime?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  reservations    Reservation[]

  @@index([tenantId])
  @@index([tenantId, lastName, firstName])
  @@index([tenantId, phone])
  @@index([tenantId, email])
}

model Reservation {
  id                    String    @id @default(uuid()) @db.Uuid
  tenantId              String    @db.Uuid
  tenant                Tenant    @relation(fields: [tenantId], references: [id])
  roomId                String    @db.Uuid
  room                  Room      @relation(fields: [roomId], references: [id])
  guestId               String    @db.Uuid
  guest                 Guest     @relation(fields: [guestId], references: [id])
  checkInDate           DateTime  @db.Date
  checkOutDate          DateTime  @db.Date // exclusive (Req 5.3)
  guestsCount           Int
  status                ReservationStatus
  bookingSource         BookingSource
  totalAmount           Decimal   @db.Decimal(15, 2)
  needsManualPricing    Boolean   @default(false)
  notes                 String?   @db.VarChar(1000)

  // PROVISIONAL lifecycle (Req 17)
  provisionalUntil      DateTime?
  confirmationTokenHash String?   @unique // SHA-256(token)
  confirmedAt           DateTime?

  // Status timestamps (Req 6.1, 6.4)
  checkedInAt           DateTime?
  checkedOutAt          DateTime?
  cancelledAt           DateTime?
  cancelledBy           String?   @db.Uuid
  noShowAt              DateTime?

  folio                 Folio?
  changeLog             ReservationChangeLog[]
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  @@index([tenantId, status])
  @@index([tenantId, roomId, checkInDate, checkOutDate])
  @@index([tenantId, status, provisionalUntil]) // для provisional-expire worker
}

enum ReservationStatus {
  PROVISIONAL
  BOOKED
  CHECKED_IN
  CHECKED_OUT
  CANCELLED
  NO_SHOW
}

enum BookingSource {
  FRONT_DESK
  WALK_IN
  BOOKING_ENGINE
}

model ReservationChangeLog {
  id            String    @id @default(uuid()) @db.Uuid
  tenantId      String    @db.Uuid
  reservationId String    @db.Uuid
  reservation   Reservation @relation(fields: [reservationId], references: [id])
  userId        String?   @db.Uuid // NULL = SYSTEM
  changeType    ReservationChangeType
  payload       Json      // before/after, reason, и т.д.
  createdAt     DateTime  @default(now())

  @@index([tenantId, reservationId, createdAt])
}

enum ReservationChangeType {
  CREATE
  UPDATE_DATES
  UPDATE_ROOM
  UPDATE_GUEST
  UPDATE_NOTES
  CANCEL
  CHECK_IN
  CHECK_OUT
  MARK_NO_SHOW
  CONFIRM
  EXPIRE
  REOPEN_FOLIO
  ADD_CHARGE
  REVERSE_CHARGE
  REVERSE_PAYMENT
}

// =========================================
// Folio / Charges / Payments
// =========================================

model Folio {
  id            String    @id @default(uuid()) @db.Uuid
  tenantId      String    @db.Uuid
  tenant        Tenant    @relation(fields: [tenantId], references: [id])
  reservationId String    @unique @db.Uuid
  reservation   Reservation @relation(fields: [reservationId], references: [id])
  state         FolioState @default(OPEN)
  closedAt      DateTime?
  reopenedAt    DateTime?
  reopenReason  String?   @db.VarChar(500)
  reopenedBy    String?   @db.Uuid
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  charges       Charge[]
  payments      Payment[]

  @@index([tenantId])
}

enum FolioState {
  OPEN
  CLOSED
  REOPENED
  CLOSED_FINAL
}

model Charge {
  id            String    @id @default(uuid()) @db.Uuid
  tenantId      String    @db.Uuid
  folioId       String    @db.Uuid
  folio         Folio     @relation(fields: [folioId], references: [id])
  category      ChargeCategory
  title         String    @db.VarChar(100)
  amount        Decimal   @db.Decimal(15, 2)  // KZT, может быть отрицательным для сторно
  occurredAt    DateTime  // Stay_Date или ad-hoc timestamp
  notes         String?   @db.VarChar(500)
  createdBy     String?   @db.Uuid // NULL = SYSTEM (auto-LODGING)

  // Reversal (частичное сторно — Req 9.20)
  reversedById  String?   @unique @db.Uuid
  reversedBy    Charge?   @relation("ChargeReversal", fields: [reversedById], references: [id])
  reverses      Charge?   @relation("ChargeReversal")
  reverseReason String?   @db.VarChar(500)

  createdAt     DateTime  @default(now())

  @@index([tenantId, folioId, occurredAt])
  @@index([tenantId, occurredAt, category])
}

enum ChargeCategory {
  LODGING
  FOOD_BEVERAGE
  OTHER
}

model Payment {
  id            String    @id @default(uuid()) @db.Uuid
  tenantId      String    @db.Uuid
  folioId       String    @db.Uuid
  folio         Folio     @relation(fields: [folioId], references: [id])
  method        PaymentMethod
  amount        Decimal   @db.Decimal(15, 2)
  kaspiReference String?  @db.VarChar(64)
  registeredAt  DateTime  @default(now())
  registeredBy  String    @db.Uuid

  // Reversal (частичное — Req 9.7)
  reversedById  String?   @unique @db.Uuid
  reversedBy    Payment?  @relation("PaymentReversal", fields: [reversedById], references: [id])
  reverses      Payment?  @relation("PaymentReversal")
  reverseReason String?   @db.VarChar(500)

  createdAt     DateTime  @default(now())

  @@index([tenantId, folioId])
  @@index([tenantId, registeredAt, method])
  @@index([tenantId, registeredBy, registeredAt]) // Shift_Report (Req 15.10)
}

enum PaymentMethod {
  CASH
  CARD
  BANK_TRANSFER
  KASPI
}

// =========================================
// Audit log (append-only)
// =========================================

model AuditLog {
  id              BigInt    @id @default(autoincrement())
  tenantId        String?   @db.Uuid // NULL для глобальных событий SUPER_ADMIN
  userId          String?   @db.Uuid // NULL = SYSTEM
  eventType       String    @db.VarChar(80) // RESERVATION_CREATED, EMAIL_SENT, ...
  entityType      String?   @db.VarChar(40)
  entityId        String?   @db.Uuid
  ipAddress       String?   @db.Inet
  outcome         AuditOutcome
  payload         Json
  createdAt       DateTime  @default(now()) @db.Timestamptz(6)

  @@index([tenantId, createdAt(sort: Desc)])
  @@index([tenantId, userId, createdAt(sort: Desc)])
  @@index([tenantId, eventType, createdAt(sort: Desc)])
}

enum AuditOutcome {
  SUCCESS
  FAILURE
}

// =========================================
// Email outbox
// =========================================

model EmailOutbox {
  id              String    @id @default(uuid()) @db.Uuid
  tenantId        String    @db.Uuid
  emailType       EmailType
  recipientEmail  String    @db.VarChar(254)
  recipientLocale Locale
  relatedEntityId String?   @db.Uuid // reservation_id или invitation_id
  payload         Json      // данные шаблона
  status          EmailStatus @default(PENDING)
  attempts        Int       @default(0)
  lastAttemptAt   DateTime?
  lastError       String?   @db.VarChar(1000)
  testMode        Boolean   @default(false)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  @@index([tenantId, status, createdAt])
  @@index([tenantId, relatedEntityId])
}

enum EmailType {
  BOOKING_CONFIRMATION
  STAFF_INVITATION
}

enum EmailStatus {
  PENDING
  SENT
  FAILED
}

// =========================================
// Invitations
// =========================================

model Invitation {
  id          String    @id @default(uuid()) @db.Uuid
  tenantId    String    @db.Uuid
  tenant      Tenant    @relation(fields: [tenantId], references: [id])
  email       String    @db.VarChar(254)
  role        Role      // RECEPTIONIST | HOUSEKEEPER
  tokenHash   String    @unique // SHA-256(invitation_token)
  expiresAt   DateTime
  status      InvitationStatus @default(PENDING)
  locale      Locale
  invitedBy   String    @db.Uuid
  acceptedAt  DateTime?
  createdAt   DateTime  @default(now())

  @@index([tenantId, email, status])
  @@index([tenantId, status])
}

enum InvitationStatus {
  PENDING
  ACCEPTED
  EXPIRED
  REVOKED
}

// =========================================
// Backups
// =========================================

model BackupSnapshotMeta {
  id              String    @id @default(uuid()) @db.Uuid
  startedAt       DateTime
  finishedAt      DateTime?
  storageLocation String    @db.VarChar(500) // s3://...
  sizeBytes       BigInt?
  sha256          String?   @db.Char(64)
  encrypted       Boolean   @default(true)
  outcome         AuditOutcome?
  errorMessage    String?   @db.VarChar(1000)
  retentionDays   Int       @default(30)

  @@index([startedAt(sort: Desc)])
}

model BackupRestoreTest {
  id              String    @id @default(uuid()) @db.Uuid
  snapshotId      String    @db.Uuid
  startedAt       DateTime
  finishedAt      DateTime?
  outcome         AuditOutcome
  errorMessage    String?   @db.VarChar(1000)

  @@index([startedAt(sort: Desc)])
}

// =========================================
// Rate limiting / Login attempts
// =========================================

model RateLimitBucket {
  id          BigInt    @id @default(autoincrement())
  scope       String    @db.VarChar(40) // BOOKING_ENGINE_IP, EMAIL_INVITE_TENANT, ...
  key         String    @db.VarChar(200) // ip:1.2.3.4 или tenant:uuid
  windowStart DateTime
  count       Int       @default(1)

  @@unique([scope, key, windowStart])
  @@index([scope, key, windowStart(sort: Desc)])
}

model LoginAttempt {
  id          BigInt    @id @default(autoincrement())
  email       String    @db.VarChar(254)
  ipAddress   String?   @db.Inet
  outcome     AuditOutcome
  attemptedAt DateTime  @default(now())

  @@index([email, attemptedAt(sort: Desc)])
}

// =========================================
// Idempotency
// =========================================

model IdempotencyKey {
  key         String    @id // UUID v4 от клиента
  tenantId    String?   @db.Uuid
  endpoint    String    @db.VarChar(120)
  requestHash String    @db.Char(64) // SHA-256 от тела запроса
  responseBody Json
  statusCode  Int
  createdAt   DateTime  @default(now())
  expiresAt   DateTime  // createdAt + 24h

  @@index([expiresAt])
}
```

### 5.2 Critical SQL constraints (Postgres-only, добавляем миграцией)

Prisma не умеет генерировать `EXCLUDE USING gist`, partial unique indexes и триггеры. Эти DDL добавляются вручную в файлы миграции:

```sql
-- ===========================================
-- 1. Расширения
-- ===========================================
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ===========================================
-- 2. EXCLUDE constraint: запрет пересечений Reservation
--    на одном Room среди active statuses (Req 5.4, 5.9)
-- ===========================================
-- Используем daterange с '[)' семантикой:
--   checkInDate включительно, checkOutDate исключительно
--   (Req 5.3 — Stay_Date semantics)
ALTER TABLE "Reservation"
  ADD CONSTRAINT reservation_no_overlap
  EXCLUDE USING gist (
    tenant_id WITH =,
    room_id WITH =,
    daterange(check_in_date, check_out_date, '[)') WITH &&
  )
  WHERE (status IN ('BOOKED', 'CHECKED_IN', 'PROVISIONAL'));

-- ===========================================
-- 3. Partial unique indexes
-- ===========================================
-- Room.number уникален в рамках тенанта среди активных (deleted_at IS NULL) — Req 3.7
CREATE UNIQUE INDEX room_tenant_number_unique
  ON "Room" (tenant_id, number)
  WHERE deleted_at IS NULL;

-- RoomType.code уникален в рамках тенанта среди активных — Req 3.3
CREATE UNIQUE INDEX room_type_tenant_code_unique
  ON "RoomType" (tenant_id, code)
  WHERE deleted_at IS NULL;

-- Tenant.slug уникален глобально — Req 1.5 (уже @unique в Prisma)

-- Уникальность активного приглашения для email в тенанте — Req 19.14
CREATE UNIQUE INDEX invitation_tenant_email_pending_unique
  ON "Invitation" (tenant_id, email)
  WHERE status = 'PENDING';

-- ===========================================
-- 4. AuditLog: append-only triggers
-- ===========================================
CREATE OR REPLACE FUNCTION audit_log_immutable()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only: % not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

-- TRUNCATE отдельно: REVOKE TRUNCATE для роли приложения
REVOKE TRUNCATE ON "AuditLog" FROM hotel_pms_app;

-- ===========================================
-- 5. RLS на tenant-scoped таблицах
-- ===========================================
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT unnest(ARRAY[
      'Reservation', 'ReservationChangeLog',
      'Room', 'RoomType', 'RatePlan', 'Guest',
      'Folio', 'Charge', 'Payment',
      'HousekeepingStatusHistory',
      'EmailOutbox', 'Invitation',
      'AuditLog', 'RateLimitBucket', 'LoginAttempt'
    ])
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id = current_setting(''app.current_tenant_id'', true)::uuid)
         WITH CHECK (tenant_id = current_setting(''app.current_tenant_id'', true)::uuid)', t);
  END LOOP;
END $$;

-- ===========================================
-- 6. Целостность Folio: запрет писать в CLOSED/CLOSED_FINAL
-- ===========================================
CREATE OR REPLACE FUNCTION folio_assert_writable()
RETURNS trigger AS $$
DECLARE st "FolioState";
BEGIN
  SELECT state INTO st FROM "Folio" WHERE id = NEW.folio_id;
  IF st IN ('CLOSED', 'CLOSED_FINAL') THEN
    RAISE EXCEPTION 'Folio % is %, no charges/payments allowed', NEW.folio_id, st;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER charge_folio_writable BEFORE INSERT ON "Charge"
  FOR EACH ROW EXECUTE FUNCTION folio_assert_writable();
CREATE TRIGGER payment_folio_writable BEFORE INSERT ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION folio_assert_writable();
```

### 5.3 Партицирование AuditLog

`AuditLog` растёт линейно с активностью. Для масштабирования (хранение ≥ 365 дней — Req 13.6) переходим на range-партицирование по `created_at` помесячно, начиная с момента, когда таблица достигает ~50 М строк. До этого живём с обычной таблицей и индексом по `(tenant_id, created_at DESC)`.

```sql
-- Псевдо-DDL миграции 6 месяцев спустя:
CREATE TABLE "AuditLog_2025_03" PARTITION OF "AuditLog"
  FOR VALUES FROM ('2025-03-01') TO ('2025-04-01');
```

---

## Components and Interfaces

### Data Flow / Sequence Diagrams

### 6.1 Создание Reservation на стойке (Requirement 5)

```mermaid
sequenceDiagram
    autonumber
    actor R as RECEPTIONIST
    participant UI as Booking_Grid (Client)
    participant SA as Server Action<br/>createReservation
    participant DB as PostgreSQL
    participant OB as EmailOutbox

    R->>UI: Drag select empty cells -> form
    UI->>SA: { roomId, dates, guestId, count, notes }
    SA->>DB: BEGIN; SET LOCAL app.current_tenant_id
    SA->>DB: SELECT room, roomType, applicable RatePlans
    SA->>SA: validate dates, capacity, notes len
    SA->>DB: INSERT Reservation (status=BOOKED, source=FRONT_DESK)
    Note over DB: EXCLUDE constraint срабатывает<br/>при пересечении
    alt overlap detected
        DB-->>SA: 23P01 exclusion_violation
        SA-->>UI: localized error
        SA->>DB: ROLLBACK
    else success
        SA->>DB: INSERT Folio (state=OPEN, balance=0)
        SA->>DB: INSERT Charges (LODGING) per Stay_Date
        SA->>DB: INSERT ReservationChangeLog (CREATE)
        SA->>DB: INSERT AuditLog (RESERVATION_CREATED, SUCCESS)
        SA->>DB: COMMIT
        SA-->>UI: { reservationId, totalAmount }
        UI->>UI: optimistic UI update
    end
```

### 6.2 Walk-in (Requirement 16)

```mermaid
sequenceDiagram
    autonumber
    actor R as RECEPTIONIST
    participant UI as Booking_Grid
    participant SA as Server Action<br/>walkIn
    participant DB as PostgreSQL

    R->>UI: Tap empty cell on today's column
    UI->>SA: { guestData|guestId, roomId, checkOutDate, count }
    SA->>DB: BEGIN ISOLATION LEVEL SERIALIZABLE
    SA->>DB: SET LOCAL app.current_tenant_id
    SA->>DB: SELECT room.housekeepingStatus
    alt status = OUT_OF_ORDER
        SA-->>UI: error: room is OUT_OF_ORDER
        SA->>DB: ROLLBACK
    else status NOT IN (CLEAN, INSPECTED)
        SA-->>UI: warning, require confirmation
    end
    SA->>DB: UPSERT Guest (or pull existing)
    SA->>DB: INSERT Reservation (status=CHECKED_IN, source=WALK_IN)
    Note over DB: EXCLUDE constraint проверяет пересечения<br/>(BOOKED/CHECKED_IN/PROVISIONAL)
    SA->>DB: INSERT Folio (OPEN)
    SA->>DB: INSERT Charges (LODGING per night)
    SA->>DB: UPDATE Reservation SET checkedInAt = now()
    SA->>DB: INSERT ReservationChangeLog (CREATE)
    SA->>DB: INSERT ReservationChangeLog (CHECK_IN)
    SA->>DB: INSERT AuditLog x2 (CREATE_RESERVATION, CHECK_IN)
    SA->>DB: COMMIT
    SA-->>UI: success
```

### 6.3 Booking_Engine: search → submit → PROVISIONAL → confirm → BOOKED (Req 17 + 19)

```mermaid
sequenceDiagram
    autonumber
    actor G as Guest
    participant BE as Booking_Engine (Public)
    participant TS as Cloudflare Turnstile
    participant SA as Server Action
    participant DB as PostgreSQL
    participant W as email-send Worker
    participant Mail as Resend / SMTP

    G->>BE: GET /book/{slug}/search?checkIn&checkOut&guests
    BE->>BE: Rate-limit check (60/60s per IP)
    BE->>DB: availabilityForRoomType(...)
    BE-->>G: List of available RoomTypes + prices

    G->>BE: Submit guest data + Turnstile token
    BE->>TS: verify(token)
    TS-->>BE: { success: true }
    BE->>SA: createProvisionalReservation()
    SA->>DB: BEGIN ISOLATION LEVEL SERIALIZABLE
    SA->>DB: SELECT FOR UPDATE candidate Rooms
    SA->>DB: pick room with smallest number lexicographically (Req 17.13)
    SA->>DB: UPSERT Guest by (phone, email)
    SA->>DB: INSERT Reservation (PROVISIONAL, BOOKING_ENGINE,<br/>provisionalUntil=now+30min,<br/>confirmationTokenHash=sha256(token))
    Note over DB: EXCLUDE constraint предотвращает race
    SA->>DB: INSERT Folio + Charges + ChangeLog(CREATE) + AuditLog
    SA->>DB: INSERT EmailOutbox (BOOKING_CONFIRMATION, locale)
    SA->>DB: COMMIT
    SA-->>BE: { reservationId, summary }
    BE-->>G: Confirmation pending page

    W->>DB: pg-boss fetch email-send job
    W->>DB: SELECT EmailOutbox WHERE status=PENDING
    W->>Mail: send(BOOKING_CONFIRMATION, locale, payload)
    Mail-->>W: 202 Accepted
    W->>DB: UPDATE EmailOutbox SET status=SENT
    W->>DB: INSERT AuditLog (EMAIL_SENT, masked email, SUCCESS)

    G->>BE: GET /book/{slug}/confirm/{token}
    BE->>SA: confirmReservationByToken(token)
    SA->>DB: BEGIN
    SA->>DB: SELECT Reservation WHERE confirmationTokenHash = sha256(token)
    alt token expired / used / wrong status
        SA-->>BE: error
    else valid
        SA->>DB: UPDATE Reservation SET status=BOOKED, confirmedAt=now()
        SA->>DB: INSERT ReservationChangeLog (CONFIRM)
        SA->>DB: INSERT AuditLog (RESERVATION_CONFIRMED, SUCCESS)
        SA->>DB: COMMIT
        BE-->>G: Confirmation page (final)
    end
```

### 6.4 Auto-expire PROVISIONAL (Req 17.31)

```mermaid
sequenceDiagram
    autonumber
    participant Cron as pg-boss schedule<br/>(every 1 min)
    participant W as provisional-expire Worker
    participant DB as PostgreSQL

    Cron->>W: trigger
    W->>DB: BEGIN
    W->>DB: SELECT id, tenant_id FROM "Reservation"<br/>WHERE status='PROVISIONAL' AND provisional_until < now()<br/>FOR UPDATE SKIP LOCKED LIMIT 100
    loop for each
        W->>DB: SET LOCAL app.current_tenant_id = ...
        W->>DB: UPDATE Reservation SET status='CANCELLED', cancelledAt=now()
        W->>DB: INSERT ReservationChangeLog (EXPIRE, userId=NULL)
        W->>DB: INSERT AuditLog (RESERVATION_EXPIRED, SYSTEM, SUCCESS)
    end
    W->>DB: COMMIT
```

`SKIP LOCKED` нужен на случай если параллельный confirm-by-token успел захватить ту же строку — тогда worker её пропустит, а confirm спокойно завершится.

### 6.5 Check-out → Folio CLOSED → реоткрытие (Req 6.10–6.15)

```mermaid
sequenceDiagram
    autonumber
    actor R as RECEPTIONIST
    actor O as HOTEL_OWNER
    participant SA as Server Action
    participant DB as PostgreSQL

    R->>SA: checkOut(reservationId)
    SA->>DB: BEGIN
    SA->>DB: SELECT folio.balance
    alt balance != 0
        SA-->>R: error: outstanding balance
        SA->>DB: ROLLBACK
    else balance = 0
        SA->>DB: UPDATE Reservation SET status=CHECKED_OUT, checkedOutAt=now()
        SA->>DB: UPDATE Folio SET state=CLOSED, closedAt=now()
        SA->>DB: UPDATE Room SET housekeepingStatus=DIRTY
        SA->>DB: INSERT ReservationChangeLog (CHECK_OUT)
        SA->>DB: INSERT HousekeepingStatusHistory (DIRTY, SYSTEM)
        SA->>DB: INSERT AuditLog (RESERVATION_CHECKED_OUT)
        SA->>DB: COMMIT
    end

    Note over R,DB: Through 24h window — owner can reopen

    O->>SA: reopenFolio(folioId, reason)
    SA->>DB: BEGIN
    SA->>DB: SELECT folio.closedAt, role
    alt role != HOTEL_OWNER
        SA-->>O: 403
    else now - closedAt > 24h
        SA-->>O: error: 24h window expired
    else reason invalid
        SA-->>O: error: reason 1..500 chars
    else valid
        SA->>DB: UPDATE Folio SET state=REOPENED, reopenedAt=now(),<br/>reopenReason=?, reopenedBy=?
        SA->>DB: INSERT ReservationChangeLog (REOPEN_FOLIO)
        SA->>DB: INSERT AuditLog (FOLIO_REOPENED, with reason)
        SA->>DB: COMMIT
    end
```

### 6.6 Audit-write в той же транзакции (Req 13.3, 13.4)

```mermaid
sequenceDiagram
    autonumber
    participant SA as Server Action
    participant DB as PostgreSQL

    SA->>DB: BEGIN
    SA->>DB: SET LOCAL app.current_tenant_id = ...
    SA->>DB: UPDATE Reservation ...
    alt бизнес-операция упала
        SA->>DB: ROLLBACK
        SA-->>SA: rethrow / log application
    else успех
        SA->>DB: INSERT AuditLog ...
        alt INSERT в AuditLog упал (trigger / constraint)
            SA->>DB: ROLLBACK
            Note over SA: Req 13.4: бизнес-транзакция отменяется
        else
            SA->>DB: COMMIT
        end
    end
```

Это реализуется helper-функцией:

```ts
export async function withAudit<T>(
  ctx: TenantContext,
  fn: (
    tx: Prisma.TransactionClient,
  ) => Promise<{ result: T; auditEntry: AuditPayload }>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      `SET LOCAL app.current_tenant_id = '${ctx.tenantId}'`,
    );
    const { result, auditEntry } = await fn(tx);
    await tx.auditLog.create({
      data: { ...auditEntry, tenantId: ctx.tenantId, userId: ctx.userId },
    });
    return result;
  });
}
```

### 6.7 Email pipeline (Req 19)

```mermaid
sequenceDiagram
    autonumber
    participant SA as Server Action
    participant DB as PostgreSQL
    participant PB as pg-boss
    participant W as email-send Worker
    participant MP as Email Provider<br/>(Resend / SMTP)

    SA->>DB: BEGIN
    SA->>DB: business writes (Reservation/Invitation)
    SA->>DB: INSERT EmailOutbox (PENDING)
    SA->>DB: INSERT pg-boss job 'email-send' with outboxId
    Note over DB: outbox + job в одной транзакции -><br/>гарантия email-or-rollback (Req 19.3)
    SA->>DB: COMMIT

    PB->>W: deliver job
    W->>DB: SELECT EmailOutbox WHERE id=...
    W->>MP: send(email)
    alt success
        MP-->>W: 200
        W->>DB: UPDATE EmailOutbox SET status=SENT
        W->>DB: INSERT AuditLog (EMAIL_SENT, masked recipient, SUCCESS)
    else transient error & attempts < 5
        MP-->>W: 5xx
        W->>PB: retry job in 1/2/4/8/16 min (exponential)
    else attempts = 5 (final fail)
        W->>DB: UPDATE EmailOutbox SET status=FAILED
        W->>DB: INSERT AuditLog (EMAIL_FAILED, masked recipient, FAILURE)
    end
```

PII-маскирование адреса для аудита (Req 19.26):

```ts
function maskEmail(addr: string) {
  const [local, domain] = addr.split("@");
  const [name, tld] = domain.split(".");
  return `${local[0]}***@${name[0]}***.${tld}`;
}
```

---

### Concurrency & Atomicity

### 7.1 Уровни изоляции

| Операция                                                    | Изоляция         | Обоснование                                                            |
| ----------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------- |
| Walk_In (Guest+Reservation+Folio+Charges одной транзакцией) | `SERIALIZABLE`   | Req 16.1 — single logical operation; конфликты через retry             |
| Booking_Engine submit                                       | `SERIALIZABLE`   | Req 17.13 — атомарность с защитой от двойной выдачи Room               |
| Reservation create / update / cancel                        | `READ COMMITTED` | EXCLUDE constraint и так блокирует пересечения; SERIALIZABLE избыточен |
| Folio reopen / close                                        | `READ COMMITTED` | Чтение balance + UPDATE state — короткая транзакция                    |
| Регистрация оплаты / charge                                 | `READ COMMITTED` | Folio state триггер защищает; balance check без gap-locks              |
| Все read-paths (RSC)                                        | `READ COMMITTED` | Default                                                                |

Retry-логика для `SERIALIZABLE`:

```ts
async function txWithRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e: any) {
      if (e.code === "40001" && i < attempts - 1) continue; // serialization_failure
      throw e;
    }
  }
  throw new Error("unreachable");
}
```

### 7.2 Race condition в availability check

Проверка доступности «software-style» (`SELECT count → INSERT`) уязвима к гонке: две параллельные транзакции читают одинаковый count, обе вставляют. Решение — переложить инвариант на БД:

```sql
EXCLUDE USING gist (
  tenant_id WITH =, room_id WITH =,
  daterange(check_in_date, check_out_date, '[)') WITH &&
) WHERE (status IN ('BOOKED','CHECKED_IN','PROVISIONAL'))
```

Алгоритм приложения:

1. (read-only) Найти кандидатов: `availabilityForRoomType(tenant, roomTypeId, range)` возвращает доступные Room.
2. Выбрать Room (для Booking_Engine — лексикографически минимальный, Req 17.13).
3. `INSERT Reservation`.
4. Если `23P01 exclusion_violation` — переводим в локализованную ошибку «нет доступности».

Это покрывает Req 5.4, 5.9, 16.5, 17.14 без блокировок таблицы и без расходного `SELECT FOR UPDATE` на весь Room_Type.

### 7.3 Idempotency keys

Для критичных POST endpoint'ов (Booking_Engine submit, регистрация оплаты, walk-in) клиент передаёт `Idempotency-Key: <UUIDv4>` в HTTP header.

```ts
async function withIdempotency<T>(
  key: string,
  endpoint: string,
  requestBody: unknown,
  fn: () => Promise<{ status: number; body: T }>,
): Promise<{ status: number; body: T }> {
  const requestHash = sha256(stableStringify(requestBody));
  return prisma.$transaction(async (tx) => {
    const existing = await tx.idempotencyKey.findUnique({ where: { key } });
    if (existing) {
      if (existing.requestHash !== requestHash) {
        return { status: 409, body: { error: "idempotency_conflict" } as any };
      }
      return { status: existing.statusCode, body: existing.responseBody as T };
    }
    const result = await fn();
    await tx.idempotencyKey.create({
      data: {
        key,
        endpoint,
        requestHash,
        responseBody: result.body as any,
        statusCode: result.status,
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    return result;
  });
}
```

Очистка просроченных ключей — отдельный pg-boss job раз в час.

---

### Folio State Machine (Requirement 6, 9)

```mermaid
stateDiagram-v2
    [*] --> OPEN : Reservation created
    OPEN --> CLOSED : check_out & balance==0 (6.4, 6.7)
    CLOSED --> REOPENED : HOTEL_OWNER reopen<br/>within 24h<br/>with reason (6.10)
    REOPENED --> CLOSED_FINAL : HOTEL_OWNER close again<br/>balance==0 (6.14)
    OPEN --> [*] : Reservation cancelled
    CLOSED --> [*] : >24h elapsed,<br/>cannot reopen (6.11)
    CLOSED_FINAL --> [*] : terminal
```

### Inputs to writability:

| Folio.state  | Charge INSERT | Payment INSERT |
| ------------ | ------------- | -------------- |
| OPEN         | ✓             | ✓              |
| CLOSED       | ✗ (Req 6.8)   | ✗ (Req 6.8)    |
| REOPENED     | ✓ (Req 6.10)  | ✓ (Req 6.10)   |
| CLOSED_FINAL | ✗             | ✗              |

Trigger `folio_assert_writable()` (см. §5.2) поддерживает этот инвариант на уровне БД.

---

### Reservation State Machine (Requirements 5, 6, 17)

```mermaid
stateDiagram-v2
    [*] --> PROVISIONAL : Booking_Engine submit (17.13)
    [*] --> BOOKED : Front_Desk / Walk-in pre-checkin (5.2, 5.13)
    [*] --> CHECKED_IN : Walk_In immediate (16.3)

    PROVISIONAL --> BOOKED : Confirm by token (17.29)
    PROVISIONAL --> CANCELLED : Auto-expire 30min (17.31)
    PROVISIONAL --> CANCELLED : Owner cancels (5.10)

    BOOKED --> CHECKED_IN : Reception check-in (6.1)
    BOOKED --> CANCELLED : User cancels (5.10)
    BOOKED --> NO_SHOW : >24h after check_in_date (6.9)

    CHECKED_IN --> CHECKED_OUT : Reception check-out & balance==0 (6.4)
    CHECKED_IN --> CANCELLED : User cancels (5.10)

    CHECKED_OUT --> [*]
    CANCELLED --> [*]
    NO_SHOW --> [*]
```

Active statuses (участвуют в EXCLUDE constraint): `PROVISIONAL`, `BOOKED`, `CHECKED_IN`. После `CANCELLED`/`NO_SHOW`/`CHECKED_OUT` — слот свободен.

Запрет редактирования (Req 5.11): `CHECKED_OUT` и `CANCELLED` — изменяется только поле `notes`.

---

### Background Workers (pg-boss)

### 10.1 Очереди и расписания

| Queue                 | Trigger                                        | Retry policy                             | Purpose                                                                                    |
| --------------------- | ---------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------ |
| `email-send`          | enqueue из Server Action                       | 5 attempts, backoff 1/2/4/8/16 min       | Отправка BOOKING_CONFIRMATION и STAFF_INVITATION (Req 19.4)                                |
| `provisional-expire`  | cron `* * * * *` (1×/мин)                      | retry 3× через 1 мин                     | Перевод PROVISIONAL → CANCELLED через 30 мин (Req 17.31)                                   |
| `pii-anonymize`       | cron `0 3 * * *` (раз в сутки)                 | retry 1× через 1 час                     | Анонимизация Guest по 7-летнему сроку (Req 21.10)                                          |
| `backup-verify`       | cron `0 4 1 * *` (раз в месяц)                 | без retry, alert SUPER_ADMIN при FAILURE | SHA-256 проверка + тестовый restore (Req 20.5, 20.7, 20.8)                                 |
| `backup-create-meta`  | cron `0 2 * * *` (ежедневно 02:00 Asia/Almaty) | retry 3× через 30 мин                    | Создание logical dump + sha256 + AES-256 шифрование + загрузка в S3 (Req 20.1, 20.6, 20.9) |
| `idempotency-cleanup` | cron `0 * * * *` (1×/час)                      | best-effort                              | Удаление IdempotencyKey с `expiresAt < now()`                                              |
| `audit-archive`       | cron `0 5 * * 0` (раз в неделю)                | best-effort                              | Перенос AuditLog старше 365 дней в холодное хранилище (опц.)                               |

### 10.2 Развёртывание

```
apps/workers/
├── src/
│   ├── boss.ts          # bootstrap pg-boss с тем же DATABASE_URL
│   ├── handlers/
│   │   ├── emailSend.ts
│   │   ├── provisionalExpire.ts
│   │   ├── piiAnonymize.ts
│   │   └── backupVerify.ts
│   └── index.ts         # регистрирует обработчики и schedules
└── package.json
```

```ts
// apps/workers/src/index.ts
import PgBoss from "pg-boss";
const boss = new PgBoss({
  connectionString: process.env.DATABASE_URL!,
  schema: "pgboss",
});
await boss.start();
await boss.work("email-send", { teamSize: 4 }, emailSend);
await boss.schedule("provisional-expire", "* * * * *");
await boss.work("provisional-expire", provisionalExpire);
// ...
```

Worker процесс — **отдельный** Node-процесс из того же монорепо. Развертывается рядом с `apps/web` (Fly.io machine, Railway service, или Vercel Cron + serverless functions для коротких задач). Подключается к **той же** managed PostgreSQL под отдельной DB-ролью `hotel_pms_worker` без RLS-ограничений (worker устанавливает `SET LOCAL app.current_tenant_id` сам перед каждой tenant-scoped операцией).

### 10.3 Pg-boss missed schedules

Если worker был оффлайн дольше cron-интервала, `provisional-expire` получит много накопленных записей и обработает их в одном запуске — это нормально, потому что мы фильтруем по `provisional_until < now()`, а не по «one-shot». Опасность только в `backup-create-meta`: если пропустили день, надо догнать.

---

### API Layer / Route Structure

### 11.1 App Router маршруты

```
apps/web/src/app/
├── (auth)/                          # неаутентифицированные
│   ├── login/page.tsx
│   ├── register-tenant/page.tsx
│   └── layout.tsx                   # без guard
│
├── (public)/                        # публичный Booking_Engine
│   └── book/
│       └── [hotelSlug]/
│           ├── page.tsx             # search form
│           ├── results/page.tsx     # search results
│           ├── checkout/page.tsx    # guest data form
│           ├── confirm/[token]/page.tsx
│           ├── widget/page.tsx      # iframe-target для embed
│           └── layout.tsx           # i18n + Turnstile, без NextAuth
│
├── admin/                           # SUPER_ADMIN
│   ├── tenants/page.tsx
│   ├── subscriptions/page.tsx
│   ├── audit/page.tsx
│   ├── backups/page.tsx
│   └── layout.tsx                   # requireRole('SUPER_ADMIN')
│
├── [hotelSlug]/                     # tenant-scoped
│   ├── layout.tsx                   # Tenant_Resolver + auth + setTenantContext
│   ├── grid/page.tsx                # Booking_Grid
│   ├── reservations/[id]/page.tsx
│   ├── rates/page.tsx
│   ├── rooms/page.tsx
│   ├── room-types/page.tsx
│   ├── guests/page.tsx
│   ├── guests/[id]/page.tsx
│   ├── folios/[id]/page.tsx
│   ├── housekeeping/page.tsx        # mobile-first для HOUSEKEEPER
│   ├── reports/
│   │   ├── occupancy/page.tsx
│   │   ├── adr-revpar/page.tsx
│   │   ├── daily-revenue/page.tsx
│   │   ├── shift/page.tsx
│   │   └── arrivals-departures/page.tsx
│   ├── settings/
│   │   ├── profile/page.tsx
│   │   ├── users/page.tsx
│   │   ├── booking-engine/page.tsx
│   │   ├── billing/page.tsx
│   │   └── audit/page.tsx
│   ├── onboarding/page.tsx          # Onboarding_Wizard
│   └── invite/[token]/page.tsx      # активация приглашения
│
├── api/
│   ├── auth/[...nextauth]/route.ts  # NextAuth handler
│   ├── grid/[hotelSlug]/poll/route.ts  # long-poll для real-time updates
│   └── health/route.ts
│
└── layout.tsx                       # next-intl provider, theme provider
```

`book.{rootDomain}` поддерживается опционально через rewrites в `next.config.js`:

```js
async rewrites() {
  return {
    beforeFiles: [
      { source: '/:path*',
        has: [{ type: 'host', value: 'book.app.hotelpms.kz' }],
        destination: '/(public)/book/:path*' },
    ],
  };
}
```

### 11.2 Server Actions для мутаций

Все мутации — Server Actions в `actions.ts` рядом с соответствующими page'ами. Read paths — Server Components с прямым Prisma (после `withTenantContext`).

Пример декоратора RBAC:

```ts
export function requireRole<R extends Role>(...allowed: R[]) {
  return async function check() {
    const session = await auth();
    if (!session?.user) throw new UnauthorizedError();
    if (!allowed.includes(session.user.role as R)) throw new ForbiddenError();
    return session;
  };
}

// Usage:
export async function reopenFolioAction(folioId: string, reason: string) {
  const session = await requireRole("HOTEL_OWNER")();
  // ...
}
```

### 11.3 Long-polling endpoint

```
GET /api/grid/{hotelSlug}/poll?since=<ETag>
```

Возвращает delta изменений Reservation/Housekeeping за последние 5 секунд. Если ничего нового — 304. Используется Booking_Grid для real-time обновления (Req 10.7, 17.21). См. §12.3.

---

### Booking_Grid Technical Design

### 12.1 Виртуализация

`@tanstack/react-virtual` для виртуализации **рядов** Room. Колонки (даты) обычно ≤ 30 — не требуют виртуализации. Для 200 Room × 30 дней = 6000 ячеек DOM-нагрузка приемлема, но виртуализация даёт запас на будущее.

```tsx
const rowVirtualizer = useVirtualizer({
  count: rooms.length,
  estimateSize: () => 56,
  overscan: 8,
  getScrollElement: () => parentRef.current,
});
```

### 12.2 Drag & Drop

`@dnd-kit/core` — accessible by default (поддержка клавиатуры через `KeyboardSensor`, `screen reader announcements`). Это закрывает Req 14.11 для перетаскивания броней.

```tsx
<DndContext sensors={[mouseSensor, keyboardSensor]} onDragEnd={handleDragEnd}>
  {/* rendered grid */}
</DndContext>
```

При drop — Server Action `moveReservation(id, newRoomId, newDates)` с проверкой через EXCLUDE constraint. Если конфликт — Server Action бросает `OverlapError`, клиент откатывает оптимистичный сдвиг.

### 12.3 Real-time updates (long polling)

В v1 — long polling с ETag. Каждые 5 секунд клиент шлёт `GET /api/grid/{slug}/poll` с заголовком `If-None-Match: <last_etag>`. Сервер:

1. Берёт `MAX(updated_at)` по `Reservation` тенанта в видимом диапазоне.
2. Если `>` last_etag → возвращает 200 с дельтой и новым ETag.
3. Иначе 304.

Это даёт «обновление в течение 5 секунд» (Req 10.7, 17.21) без WebSocket-инфраструктуры. SSE — опция в v1.5 (один SSE-эндпоинт на тенанта; масштабируем при необходимости).

### 12.4 RSC + Client Component split

- Серверная часть (`page.tsx`) — RSC: загружает Reservation за диапазон, передаёт сериализованные данные клиенту.
- Клиентская часть (`<BookingGridClient>`) — только интерактивность: DnD, выделение пустых ячеек, открытие модалки бронирования.
- Кеширование чтения через `next/cache` с `revalidateTag('grid:${tenantId}')` после мутаций.

### 12.5 Цветовое кодирование статусов

| Reservation_Status | Tailwind token                 | Контраст с белым текстом |
| ------------------ | ------------------------------ | ------------------------ |
| PROVISIONAL        | `amber-500`                    | 4.6:1                    |
| BOOKED             | `sky-600`                      | 7.1:1                    |
| CHECKED_IN         | `emerald-600`                  | 6.5:1                    |
| CHECKED_OUT        | `slate-400` (с тёмным текстом) | 5.2:1                    |
| CANCELLED          | `slate-200` strikethrough      | —                        |
| NO_SHOW            | `rose-600`                     | 6.0:1                    |

Все ≥ 4.5:1 (Req 4.5, 14.10). PROVISIONAL дополнительно помечается иконкой ⏳ и `aria-label="ожидает подтверждения"` (Req 5.14).

---

### Booking_Engine Technical Design

### 13.1 Изоляция

Отдельный route group `(public)` без NextAuth. Layout не подгружает аутентификационный контекст и не имеет хедера PMS. Tenant_Resolver работает по `[hotelSlug]` параметру URL.

### 13.2 Cloudflare Turnstile

```tsx
// Client component
"use client";
export function TurnstileWidget({ onToken }: { onToken: (t: string) => void }) {
  return (
    <div
      className="cf-turnstile"
      data-sitekey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY}
      data-callback={(t: string) => onToken(t)}
    />
  );
}
```

Серверная верификация (Req 17.32, 17.33):

```ts
async function verifyTurnstile(token: string, remoteIp: string) {
  const r = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        secret: process.env.TURNSTILE_SECRET,
        response: token,
        remoteip: remoteIp,
      }),
    },
  );
  const data = await r.json();
  return data.success === true;
}
```

### 13.3 Rate limiting

Скользящее окно 60 секунд / 60 запросов на IP (Req 17.23):

```ts
async function rateLimit(ip: string, scope = "BOOKING_ENGINE_IP") {
  const windowStart = new Date(Math.floor(Date.now() / 60000) * 60000);
  const result = await prisma.$transaction(async (tx) => {
    return tx.rateLimitBucket.upsert({
      where: { scope_key_windowStart: { scope, key: `ip:${ip}`, windowStart } },
      update: { count: { increment: 1 } },
      create: { scope, key: `ip:${ip}`, windowStart, count: 1 },
    });
  });
  if (result.count > 60) throw new RateLimitError();
}
```

Cleanup просроченных bucket'ов — pg-boss job раз в день.

### 13.4 Availability function

```ts
// packages/db/src/availability.ts
export async function availabilityForRoomType(
  tx: Prisma.TransactionClient,
  tenantId: string,
  roomTypeId: string,
  checkIn: Date,
  checkOut: Date,
  housekeepingExclude: HousekeepingStatus[] = ["OUT_OF_ORDER"],
): Promise<Room[]> {
  return tx.$queryRaw<Room[]>`
    SELECT r.*
    FROM "Room" r
    WHERE r.tenant_id = ${tenantId}::uuid
      AND r.room_type_id = ${roomTypeId}::uuid
      AND r.deleted_at IS NULL
      AND r.housekeeping_status <> ALL(${housekeepingExclude}::"HousekeepingStatus"[])
      AND NOT EXISTS (
        SELECT 1 FROM "Reservation" res
        WHERE res.tenant_id = ${tenantId}::uuid
          AND res.room_id = r.id
          AND res.status IN ('BOOKED', 'CHECKED_IN', 'PROVISIONAL', 'CHECKED_OUT')
          AND daterange(res.check_in_date, res.check_out_date, '[)') &&
              daterange(${checkIn}::date, ${checkOut}::date, '[)')
      )
    ORDER BY r.number ASC
  `;
}
```

(Включаем `CHECKED_OUT` в фильтр Booking_Engine согласно Req 17.8, чтобы не предлагать ту же комнату на пересекающиеся даты в прошлом.)

### 13.5 PROVISIONAL → BOOKED через token

```ts
"use server";
export async function confirmReservationByToken(slug: string, token: string) {
  return txWithRetry(async () =>
    prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { slug } });
      await tx.$executeRawUnsafe(
        `SET LOCAL app.current_tenant_id = '${tenant.id}'`,
      );
      const tokenHash = sha256(token);
      const reservation = await tx.reservation.findUnique({
        where: { confirmationTokenHash: tokenHash },
      });
      if (!reservation || reservation.status !== "PROVISIONAL")
        throw new TokenInvalidError();
      if (reservation.provisionalUntil! < new Date())
        throw new TokenExpiredError();
      const updated = await tx.reservation.update({
        where: { id: reservation.id },
        data: {
          status: "BOOKED",
          confirmedAt: new Date(),
          confirmationTokenHash: null,
        },
      });
      await tx.reservationChangeLog.create({
        data: {
          /* CONFIRM */
        },
      });
      await tx.auditLog.create({
        data: {
          /* RESERVATION_CONFIRMED, SUCCESS */
        },
      });
      return updated;
    }),
  );
}
```

### 13.6 Embeddable widget

```ts
// packages/embed/src/index.ts
(function () {
  const cfg = (window as any).hotelPmsConfig;
  const iframe = document.createElement("iframe");
  iframe.src = `https://book.app.hotelpms.kz/${cfg.slug}/widget`;
  iframe.style.cssText = "width:100%;height:600px;border:0;";
  iframe.setAttribute("title", "Бронирование номера");
  cfg.target.appendChild(iframe);
})();
```

Бандл строится через `esbuild` отдельно в `packages/embed`, выкладывается на CDN-роут `/embed.js`.

---

### Email_Service Design

### 14.1 Outbox pattern

Email-задача создаётся в той же DB-транзакции, что и бизнес-операция:

```ts
await prisma.$transaction(async (tx) => {
  const reservation = await tx.reservation.create({ data: { ... } });
  await tx.emailOutbox.create({
    data: {
      tenantId, emailType: 'BOOKING_CONFIRMATION',
      recipientEmail: guest.email!, recipientLocale: locale,
      relatedEntityId: reservation.id,
      payload: { reservationId: reservation.id, /* ... */ },
      status: 'PENDING',
    },
  });
  // pg-boss enqueue в той же транзакции через connection
  await tx.$executeRaw`
    INSERT INTO pgboss.job (id, name, data) VALUES (gen_random_uuid(), 'email-send', ${JSON.stringify({ outboxId: ... })}::jsonb)
  `;
});
```

(В реализации — обёртка `enqueueEmail(tx, payload)`.)

### 14.2 Worker handler

```ts
async function emailSend(job: PgBoss.Job<{ outboxId: string }>) {
  const item = await prisma.emailOutbox.findUniqueOrThrow({
    where: { id: job.data.outboxId },
  });
  if (item.status !== "PENDING") return; // already handled
  if (item.testMode) {
    await prisma.emailOutbox.update({
      where: { id: item.id },
      data: { status: "SENT" },
    });
    return;
  }
  const provider = selectProvider(); // Resend → SMTP fallback
  const tpl = await renderTemplate(
    item.emailType,
    item.recipientLocale,
    item.payload,
  );
  try {
    await provider.send({ to: item.recipientEmail, ...tpl });
    await prisma.emailOutbox.update({
      where: { id: item.id },
      data: {
        status: "SENT",
        attempts: { increment: 1 },
        lastAttemptAt: new Date(),
      },
    });
    await writeAuditMaskedEmail("EMAIL_SENT", item, "SUCCESS");
  } catch (err: any) {
    const attempts = item.attempts + 1;
    if (attempts >= 5) {
      await prisma.emailOutbox.update({
        where: { id: item.id },
        data: {
          status: "FAILED",
          attempts,
          lastAttemptAt: new Date(),
          lastError: String(err).slice(0, 1000),
        },
      });
      await writeAuditMaskedEmail("EMAIL_FAILED", item, "FAILURE");
    } else {
      throw err; // pg-boss выполнит retry с backoff
    }
  }
}
```

pg-boss конфигурируется с retry policy `{ retryLimit: 5, retryDelay: 60, retryBackoff: true }` — задержки 1, 2, 4, 8, 16 минут (Req 19.4).

### 14.3 React Email + i18n

Шаблоны в `packages/shared/email-templates/`:

```
email-templates/
├── BookingConfirmation/
│   ├── ru.tsx
│   ├── kk.tsx
│   └── en.tsx
└── StaffInvitation/
    ├── ru.tsx
    ├── kk.tsx
    └── en.tsx
```

Каждый шаблон — React Email компонент (`@react-email/components`), рендерится в HTML через `render(<Template {...props} />)`. Резерв на `ru` — Req 12.13, 19.8.

### 14.4 Provider abstraction

```ts
export interface EmailProvider {
  send(p: EmailPayload): Promise<void>;
}

export class ResendProvider implements EmailProvider {
  /* ... */
}
export class SmtpProvider implements EmailProvider {
  /* nodemailer */
}
export class TestModeProvider implements EmailProvider {
  async send() {
    /* no-op */
  }
}

export function selectProvider(): EmailProvider {
  if (process.env.EMAIL_TEST_MODE === "true") return new TestModeProvider();
  if (process.env.RESEND_API_KEY) return new ResendProvider();
  return new SmtpProvider();
}
```

Req 19.29 закрывается через `EMAIL_TEST_MODE=true` SaaS-уровневую переменную: записи в `EmailOutbox` создаются со статусом `SENT` и пометкой `testMode = true`, фактическая отправка не выполняется.

### 14.5 Per-tenant и per-recipient rate limits (Req 19.21, 19.23)

Используется тот же `RateLimitBucket` с `scope`:

- `EMAIL_INVITE_TENANT` — окно 24 часа, лимит 50 на тенанта.
- `EMAIL_BOOKING_RECIPIENT` — окно 1 час, лимит 10 на email.

Проверка происходит **до** записи в `EmailOutbox`, но в той же транзакции.

---

### Authentication & Authorization

### 15.1 NextAuth.js v5 (Auth.js)

```ts
// apps/web/src/auth.ts
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 8 * 3600 }, // 8h, Req 2.3
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {}, hotelSlug: {} },
      authorize: async (creds) => {
        await assertNotLocked(creds.email);
        const user = await findUserForLogin(creds.hotelSlug, creds.email);
        if (
          !user ||
          !(await bcrypt.compare(creds.password, user.passwordHash))
        ) {
          await recordLoginAttempt(creds.email, "FAILURE");
          await maybeLockEmail(creds.email);
          throw new InvalidCredentialsError(); // Req 2.12 — единое сообщение
        }
        await recordLoginAttempt(creds.email, "SUCCESS");
        return {
          id: user.id,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId,
        };
      },
    }),
  ],
  callbacks: {
    jwt: ({ token, user }) => ({ ...token, ...user }),
    session: ({ session, token }) => ({
      ...session,
      user: { ...session.user, ...token },
    }),
  },
});
```

- bcrypt cost = 12 (Req 2.2 требует ≥10; 12 — текущий best practice).
- JWT в **httpOnly + Secure + SameSite=Lax** cookie.
- Sliding refresh: каждое обновление страницы продлевает session на 8 часов от момента активности.

### 15.2 Lockout (Req 2.13)

```ts
async function maybeLockEmail(email: string) {
  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
  const failures = await prisma.loginAttempt.count({
    where: { email, outcome: "FAILURE", attemptedAt: { gte: fifteenMinAgo } },
  });
  // Блокировка при ≥ 5 неуспешных попыток за 15 минут
}

async function assertNotLocked(email: string) {
  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
  const failures = await prisma.loginAttempt.count({
    where: { email, outcome: "FAILURE", attemptedAt: { gte: fifteenMinAgo } },
  });
  if (failures >= 5) throw new AccountLockedError();
}
```

### 15.3 RBAC

| Роль           | Доступ                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `SUPER_ADMIN`  | `/admin/*`, все тенанты, без RLS-ограничений (отдельная DB-роль `hotel_pms_admin`)                                             |
| `HOTEL_OWNER`  | `/{hotelSlug}/*` своего тенанта, все операции, включая reopen Folio, reverse                                                   |
| `RECEPTIONIST` | Booking_Grid, Reservation, Guest, Folio (charges/payments), check-in, check-out — но не управление номерным фондом, не reverse |
| `HOUSEKEEPER`  | Только `/{hotelSlug}/housekeeping`, только обновление статуса (не `OUT_OF_ORDER`)                                              |

Декоратор `requireRole('HOTEL_OWNER')` на каждом Server Action; чтения в RSC проверяют роль до `Prisma` запроса. RLS закрывает кросс-тенант утечки даже при ошибке кода.

---

### Internationalization (i18n)

### 16.1 next-intl

```
apps/web/src/i18n/
├── messages/
│   ├── ru.json
│   ├── kk.json
│   └── en.json
└── config.ts
```

```ts
// apps/web/src/i18n/config.ts
export const locales = ["ru", "kk", "en"] as const;
export const defaultLocale = "ru";
```

Rendering layout:

```tsx
// apps/web/src/app/[hotelSlug]/layout.tsx
import { NextIntlClientProvider } from "next-intl";
const messages = await getMessages(locale);
return (
  <NextIntlClientProvider locale={locale} messages={messages}>
    {children}
  </NextIntlClientProvider>
);
```

### 16.2 Резерв на ru (Req 12.13)

`getMessages` загружает выбранный locale, при отсутствии ключа возвращает `messages.ru[key]`. Никогда не показываем сырой ключ или пустую строку.

```ts
export async function tWithFallback(locale: Locale, key: string) {
  const primary = await loadMessages(locale);
  const ru = locale === "ru" ? primary : await loadMessages("ru");
  return primary[key] ?? ru[key] ?? `[missing:${key}]`; // последний fallback в dev
}
```

### 16.3 Переключение языка

```ts
"use server";
export async function setLocale(locale: Locale) {
  const session = await auth();
  if (session?.user) {
    await prisma.user.update({
      where: { id: session.user.id },
      data: { preferredLocale: locale },
    });
  }
  cookies().set("NEXT_LOCALE", locale, {
    httpOnly: false,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect((await headers()).get("referer") ?? "/");
}
```

### 16.4 Email templates locale

`EmailOutbox.recipientLocale` определяется при enqueue:

- `BOOKING_CONFIRMATION`: язык, выбранный гостем в Booking_Engine (Req 19.7).
- `STAFF_INVITATION`: язык, выбранный HOTEL_OWNER при создании приглашения (Req 19.7, 19.13).

---

### UI / Design System

### 17.1 shadcn/ui

Компоненты копируются (не импортируются как зависимость) в `apps/web/src/components/ui/` — это рекомендованная практика shadcn/ui. Все используют Radix UI primitives, что закрывает Req 14.11 (клавиатурная навигация) и Req 14.12 (`aria-*`) by default.

### 17.2 Tailwind theme tokens

```ts
// apps/web/tailwind.config.ts
export default {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        accent: {
          /* ... */
        },
        muted: {
          /* ... */
        },
        destructive: {
          /* ... */
        },
        // Reservation_Status colors
        status: {
          provisional: "hsl(45 93% 47%)", // amber-500
          booked: "hsl(201 90% 45%)", // sky-600
          checkedIn: "hsl(160 84% 39%)", // emerald-600
          checkedOut: "hsl(215 20% 65%)", // slate-400
          cancelled: "hsl(215 16% 80%)", // slate-300
          noShow: "hsl(346 87% 50%)", // rose-600
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
```

Токены `--primary`, `--primary-foreground` определены в `globals.css` отдельно для `:root` и `.dark`.

### 17.3 Dark mode

`next-themes`:

```tsx
<ThemeProvider attribute="class" defaultTheme="system" enableSystem>
  {children}
</ThemeProvider>
```

Сохранение выбора в `User.preferredTheme` — Server Action `setTheme()`. Req 14.2–14.4.

### 17.4 Иконки и шрифт

- Lucide React (`lucide-react`) — единая семантика иконок, легко делать text alternatives через prop `aria-label`.
- Inter с подмножеством `latin`, `cyrillic` через `next/font/google`:

```tsx
const inter = Inter({
  subsets: ["latin", "cyrillic"],
  variable: "--font-inter",
});
```

Казахский кириллический алфавит покрывается subset `cyrillic-ext`.

### 17.5 Skeleton loading (Req 14.14)

shadcn/ui `<Skeleton>` для блоков с ожиданием > 200 ms. В Next.js 14 используем `loading.tsx` рядом с `page.tsx` для маршрутного skeleton + `<Suspense fallback={<Skeleton/>}>` для частичного.

---

### Non-functional

### 18.1 Backups & DR (Requirement 20)

**Двухуровневая стратегия:**

1. **Managed PostgreSQL PITR** (Neon / Supabase / RDS) — обеспечивает RPO ≤ 5 минут де-факто за счёт continuous WAL archiving. Закрывает требование RPO ≤ 24 часа (Req 20.3) с большим запасом.
2. **Daily logical dump** (`pg_dump --format=custom`) в S3-совместимое хранилище:
   - SHA-256 чек-сумма (Req 20.6).
   - AES-256 шифрование с ключом из KMS, если хранилище за пределами РК (Req 20.9).
   - Retention 30+ дней (Req 20.2).
   - Метаданные в `BackupSnapshotMeta`.
3. **Monthly restore test** — pg-boss `backup-verify` job: pull dump из S3 → проверить SHA-256 (Req 20.7, 20.8) → restore в одноразовый instance → smoke-проверка таблиц → запись в `BackupRestoreTest`.
4. **Failure alert** — при ошибке создания бэкапа уведомление SUPER_ADMIN в течение 1 часа (Req 20.10) через тот же Email_Service с шаблоном `BACKUP_FAILED`.

### 18.2 PII (Requirement 21)

```ts
"use server";
export async function anonymizeGuest(guestId: string, byUserId: string) {
  return prisma.$transaction(async (tx) => {
    const g = await tx.guest.findUniqueOrThrow({ where: { id: guestId } });
    await tx.guest.update({
      where: { id: g.id },
      data: {
        lastName: `АНОНИМ-${g.id}`,
        firstName: `АНОНИМ-${g.id}`,
        middleName: "",
        citizenship: "",
        birthDate: new Date("1900-01-01"),
        documentType: "АНОНИМ",
        documentNumber: "АНОНИМ",
        phone: null,
        email: null,
        isAnonymized: true,
        anonymizedAt: new Date(),
      },
    });
    // Reservation, Folio, Charge, Payment не трогаем → Req 21.8
    await tx.auditLog.create({
      data: {
        tenantId: g.tenantId,
        userId: byUserId,
        eventType: "PII_ANONYMIZE",
        entityType: "Guest",
        entityId: g.id,
        outcome: "SUCCESS",
        payload: {},
      },
    });
  });
}
```

`pii-anonymize` worker раз в сутки находит Guest без Reservation с `checkedOutAt > now()-7y` и анонимизирует.

### 18.3 API performance (Req 22)

Ключевые индексы (помимо PK/FK):

| Таблица         | Индекс                                                                                                        | Зачем                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Reservation     | `(tenantId, roomId, checkInDate, checkOutDate)`                                                               | EXCLUDE constraint + Booking_Grid range query |
| Reservation     | `(tenantId, status)`                                                                                          | Фильтр по active statuses                     |
| Reservation     | `(tenantId, status, provisionalUntil)`                                                                        | provisional-expire worker                     |
| RatePlan        | `(tenantId, roomTypeId, validFrom, validTo)`                                                                  | Pricing_Service                               |
| Guest           | `(tenantId, lastName, firstName)` + `(tenantId, phone)` + `(tenantId, email)`                                 | Поиск гостя (Req 7.2)                         |
| AuditLog        | `(tenantId, createdAt DESC)` + `(tenantId, eventType, createdAt DESC)` + `(tenantId, userId, createdAt DESC)` | Req 13.5                                      |
| Charge          | `(tenantId, folioId, occurredAt)` + `(tenantId, occurredAt, category)`                                        | Folio rendering + reports                     |
| Payment         | `(tenantId, registeredBy, registeredAt)`                                                                      | Shift_Report (Req 15.10)                      |
| EmailOutbox     | `(tenantId, status, createdAt)`                                                                               | Worker dispatch                               |
| LoginAttempt    | `(email, attemptedAt DESC)`                                                                                   | Lockout check                                 |
| RateLimitBucket | `(scope, key, windowStart DESC)`                                                                              | Rate limit lookup                             |

Read paths используют RSC + `next/cache` + `revalidateTag` после мутаций → cache hit на горячих страницах. Booking_Grid 14-дневный диапазон покрывается одним SELECT с одним планом → p95 ≤ 500 ms (Req 22.2).

### 18.4 Soft delete (Requirement 23)

Дефолтный Prisma scope через middleware:

```ts
prisma.$use(async (params, next) => {
  if (params.model === "Room" || params.model === "RoomType") {
    if (
      params.action === "findUnique" ||
      params.action === "findFirst" ||
      params.action === "findMany"
    ) {
      params.args.where = { ...params.args.where, deletedAt: null };
    }
  }
  return next(params);
});
```

Admin-scope для просмотра удалённых — отдельная функция `findIncludingDeleted()`, которая не проходит через middleware (использует `prisma.$queryRaw`). Reservation, Folio, Charge, Payment, AuditLog **не имеют** `deletedAt` — Req 23.6.

### 18.5 Audit log scaling

- AuditLog партицируется по месяцам, начиная с момента ~50М строк.
- Append-only обеспечивается trigger'ом `audit_log_immutable()` (см. §5.2).
- Партиции старше 365 дней могут перемещаться в холодное хранилище pg-boss job'ом `audit-archive`, но запись остаётся читаемой через `EXTERNAL TABLE` или logical replica.

---

### Project Structure

```
hotel-pms/
├── apps/
│   ├── web/                           # Next.js App Router
│   │   ├── src/
│   │   │   ├── app/                   # маршруты (см. §11.1)
│   │   │   ├── components/
│   │   │   │   ├── ui/                # shadcn/ui copies
│   │   │   │   ├── booking-grid/
│   │   │   │   ├── booking-engine/
│   │   │   │   ├── folio/
│   │   │   │   └── housekeeping/
│   │   │   ├── lib/
│   │   │   │   ├── tenant-context.ts
│   │   │   │   ├── audit.ts
│   │   │   │   ├── idempotency.ts
│   │   │   │   ├── rate-limit.ts
│   │   │   │   └── email/
│   │   │   ├── i18n/
│   │   │   │   ├── messages/{ru,kk,en}.json
│   │   │   │   └── config.ts
│   │   │   ├── auth.ts
│   │   │   └── middleware.ts
│   │   ├── tailwind.config.ts
│   │   ├── next.config.js
│   │   └── package.json
│   │
│   └── workers/                       # Node-процесс
│       ├── src/
│       │   ├── boss.ts
│       │   ├── handlers/
│       │   │   ├── emailSend.ts
│       │   │   ├── provisionalExpire.ts
│       │   │   ├── piiAnonymize.ts
│       │   │   ├── backupCreate.ts
│       │   │   ├── backupVerify.ts
│       │   │   └── idempotencyCleanup.ts
│       │   └── index.ts
│       └── package.json
│
├── packages/
│   ├── db/                            # Prisma schema + migrations + helpers
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   └── migrations/
│   │   │       ├── 0001_init/
│   │   │       │   └── migration.sql
│   │   │       ├── 0002_exclude_constraints/
│   │   │       │   └── migration.sql        # btree_gist + EXCLUDE
│   │   │       ├── 0003_rls/
│   │   │       │   └── migration.sql
│   │   │       └── 0004_audit_triggers/
│   │   │           └── migration.sql
│   │   ├── src/
│   │   │   ├── client.ts                    # PrismaClient with extensions
│   │   │   ├── tenant-context.ts
│   │   │   └── availability.ts
│   │   └── package.json
│   │
│   ├── shared/                        # zod-schemas, types, money/date utils
│   │   ├── src/
│   │   │   ├── schemas/
│   │   │   ├── money.ts
│   │   │   ├── date.ts
│   │   │   └── email-templates/
│   │   └── package.json
│   │
│   ├── embed/                         # отдельный esbuild bundle для widget
│   │   ├── src/index.ts
│   │   └── package.json
│   │
│   └── ui/                            # OPTIONAL shared design tokens
│       └── package.json
│
├── tests/
│   ├── pbt/                           # property-based tests (fast-check)
│   ├── e2e/                           # Playwright
│   └── unit/                          # Vitest
│
├── package.json                       # workspace root
├── pnpm-workspace.yaml
├── turbo.json
└── README.md
```

---

## Correctness Properties

_Свойство (property) — это характеристика или поведение, которое должно выполняться во всех валидных исполнениях системы. Свойства — это формальная спецификация, выступающая мостом между человекочитаемыми требованиями и машинно-проверяемыми гарантиями корректности. В отличие от примеров, свойство универсально квантифицировано («для всех X, P(X) выполняется») и проверяется на сотнях случайно сгенерированных входов через property-based testing._

Hotel PMS содержит существенный объём чистой логики (no-overlap, balance arithmetic, pricing, state machines, tenant isolation, anonymization), для которой PBT даёт максимальную ценность. UI/perf-критерии (LCP, INP, layout, контраст) проверяются другими методами — axe-core, Lighthouse, snapshot tests — и **не** включены в PBT-набор.

Реализация свойств — на `fast-check` (TypeScript). Каждый property test:

- запускает минимум 100 итераций;
- помечен комментарием `// Feature: hotel-pms, Property N: <текст>`;
- в части тестов использует in-memory модель Prisma; в части — реальную тестовую PostgreSQL (через testcontainers) для проверки DB-инвариантов (EXCLUDE, RLS, triggers).

### Property 1: Tenant Isolation

_Для любых_ двух тенантов A и B с произвольными доменными данными и для любого пользователя, аутентифицированного в тенанте A, любой запрос на чтение или запись через приложение SHALL возвращать только записи с `tenant_id = A` и SHALL отклонять любые попытки записи с `tenant_id ≠ A`.

Дополнительно: попытка любого запроса без установленного `app.current_tenant_id` SHALL быть отклонена БД.

**Validates: Requirements 1.1, 1.3, 1.4, 1.7, 1.8, 1.9, 1.10**

### Property 2: No-Overlap Invariant

_Для любого_ набора Reservation в одном тенанте на одном Room, для любых двух Reservation A и B в активных статусах (`BOOKED`, `CHECKED_IN`, `PROVISIONAL`), пересечение их Stay_Date диапазонов (с `[)` семантикой: заезд включительно, выезд исключительно) SHALL быть пустым множеством.

Любая попытка создания, обновления дат или перетаскивания Reservation, нарушающая этот инвариант, SHALL быть отклонена БД (через `EXCLUDE USING gist`) и не SHALL изменить состояние данных.

**Validates: Requirements 5.3, 5.4, 5.8, 5.9, 5.14, 4.7, 4.8, 16.5, 17.8, 17.14**

### Property 3: Folio Balance Equality

_Для любого_ Folio с произвольным набором Charge (включая частичные сторно) и Payment (включая частичные сторно), вычисленный непогашенный остаток SHALL равняться:

```
balance = SUM(Charge.amount where reversedById IS NULL)
        - SUM(Charge.amount of reversal Charges)
        - SUM(Payment.amount where reversedById IS NULL)
        + SUM(Payment.amount of reversal Payments)
```

рассчитанному с точностью до 2 десятичных знаков по правилу банковского округления.

**Validates: Requirements 9.5, 9.7, 9.20, 8.4**

### Property 4: Folio Non-Negative Final Balance

_Для любой_ последовательности валидных операций над Folio, заканчивающейся переходом Folio → `CLOSED` или `CLOSED_FINAL`, итоговый непогашенный остаток SHALL равняться `0.00 KZT`. Любая регистрация Payment, после которой суммарная оплата превысила бы суммарные начисления, SHALL быть отклонена.

**Validates: Requirements 6.4, 6.6, 6.14, 6.15, 9.11**

### Property 5: Booking_Source Determinism

_Для любого_ успешно созданного Reservation:

- если путь создания — Server Action из интерфейса стойки, `bookingSource = FRONT_DESK`;
- если путь создания — Walk_In, `bookingSource = WALK_IN`;
- если путь создания — Booking_Engine submit, `bookingSource = BOOKING_ENGINE` (независимо от того, в `PROVISIONAL` он или уже подтверждён в `BOOKED`).

`bookingSource` после создания неизменяем; никакой Server Action или DB-trigger не SHALL изменять его значение.

**Validates: Requirements 17.1, 17.2, 17.3, 17.4**

### Property 6: PROVISIONAL TTL

_Для любого_ Reservation, созданного через Booking_Engine в статусе `PROVISIONAL` с `provisionalUntil = createdAt + 30min`:

- если до `provisionalUntil` гость прошёл по валидному `confirmation token`, статус становится `BOOKED`, токен помечается использованным, повторное использование того же токена SHALL быть отклонено;
- если `provisionalUntil` истекло без подтверждения, при следующем запуске worker `provisional-expire` статус становится `CANCELLED`, и Reservation освобождает слот Room/Stay_Date в EXCLUDE constraint.

Не существует исполнения, в котором `PROVISIONAL` Reservation остаётся в этом статусе после истечения `provisionalUntil + 1 минута` (в рамках штатной работы worker'а).

**Validates: Requirements 17.13, 17.29, 17.30, 17.31**

### Property 7: Audit-Or-Rollback

_Для любой_ бизнес-операции из перечня Req 13.1, выполненной в одной транзакции:

- если бизнес-операция и запись в `AuditLog` обе успешны, обе SHALL быть зафиксированы (COMMIT);
- если запись в `AuditLog` падает (ограничение, trigger, constraint), бизнес-операция SHALL быть откачена (ROLLBACK), состояние данных не SHALL измениться;
- если бизнес-операция падает, запись в `AuditLog` не SHALL появиться.

То же свойство распространяется на атомарность Walk_In (Req 16.1, 16.8), Booking_Engine submit (Req 17.13, 17.15) и массовое создание Room в Onboarding (Req 18.10).

**Validates: Requirements 13.3, 13.4, 13.7, 16.1, 16.8, 17.13, 17.15, 18.10**

### Property 8: Email Outbox-Or-Rollback

_Для любой_ бизнес-операции, требующей отправки транзакционного письма (создание Reservation через Booking_Engine, создание Invitation):

- если бизнес-операция успешна, ровно одна запись `EmailOutbox` со статусом `PENDING` SHALL существовать в той же транзакции;
- если запись в `EmailOutbox` падает, бизнес-операция SHALL быть откачена;
- факт фактической доставки письма провайдером не влияет на коммит инициирующей транзакции (Req 19.5 — после 5 неуспешных попыток статус `FAILED`, инициирующая операция остаётся в БД).

**Validates: Requirements 19.2, 19.3, 19.5**

### Property 9: Anonymization Preserves Financial History

_Для любого_ Guest с произвольным набором связанных Reservation, Folio, Charge, Payment, после выполнения `anonymizeGuest(guestId)`:

- все PII-поля Guest заменены на детерминированные плейсхолдеры (Req 21.3);
- `Guest.isAnonymized = true`, `anonymizedAt` установлено;
- множество, числа и суммы Reservation, Folio, Charge, Payment, ReservationChangeLog, AuditLog, ссылающихся на этот Guest, SHALL остаться неизменными (тот же набор id, те же даты, те же суммы);
- ссылки `reservation.guestId` SHALL остаться валидными и разрешимыми.

**Validates: Requirements 21.3, 21.8, 23.7**

### Property 10: Soft-Delete Invisibility

_Для любой_ Room или RoomType с `deletedAt ≠ NULL`:

- любая доменная операция (Booking_Grid, Booking_Engine search, Onboarding, Reports) SHALL не возвращать эту запись;
- попытка создать новый Reservation на удалённый Room SHALL быть отклонена;
- ссылки из исторических Reservation на удалённую запись SHALL оставаться валидными и разрешимыми через admin scope (`findIncludingDeleted`);
- запись AuditLog, ссылающаяся на эту запись, SHALL оставаться разрешимой.

**Validates: Requirements 23.1, 23.2, 23.3, 23.4, 23.6**

### Property 11: Pricing Reproducibility & Determinism

_Для любого_ Reservation с фиксированным набором применимых RatePlan, повторный вызов `Pricing_Service.compute(reservation)` SHALL вернуть одинаковую итоговую стоимость, вычисленную как сумма цены применимого RatePlan для каждой Stay_Date диапазона.

При наличии нескольких применимых RatePlan на одну Stay_Date, выбирается RatePlan с наиболее поздним `createdAt`, при равенстве `createdAt` — RatePlan с лексикографически меньшим `id`. Этот выбор детерминирован: повторный вызов на тех же входах даёт тот же результат.

При отсутствии применимого RatePlan хотя бы на одну Stay_Date, Reservation помечен `needsManualPricing = true` и `totalAmount = 0.00`.

**Validates: Requirements 8.4, 8.5, 8.6, 8.7**

### Property 12: Money Rounding Consistency

_Для любого_ денежного значения в KZT, представленного как `Decimal`, после применения банковского округления (`HALF_EVEN`) до 2 десятичных знаков:

- результат имеет ровно 2 десятичных знака;
- округление коммутирует с конкатенацией: `round(round(a) + round(b)) = round(a + b)` для значений с ≤ 2 десятичными знаками;
- сериализация → десериализация Decimal сохраняет значение (round-trip property);
- форматирование `12 500 ₸` (с неразрывным пробелом — Req 8.9) — round-trip-able через `parseAmount(format(x)) = x`.

**Validates: Requirements 8.1, 8.9, 9.2, 15.7, 15.8, 15.9, 15.10**

### Property 13: Reservation_Status Legality (State Machine)

_Для любого_ Reservation, его последовательность переходов `Reservation_Status` SHALL быть валидной согласно конечному автомату §9:

```
PROVISIONAL → {BOOKED, CANCELLED}
BOOKED      → {CHECKED_IN, CANCELLED, NO_SHOW}
CHECKED_IN  → {CHECKED_OUT, CANCELLED}
CHECKED_OUT → {} (terminal)
CANCELLED   → {} (terminal)
NO_SHOW     → {} (terminal)
```

Аналогично для Folio (§8): `OPEN → CLOSED → REOPENED → CLOSED_FINAL`, без обратных переходов.

Аналогично для Housekeeping_Status: при роли `HOUSEKEEPER` разрешены только переходы между `{CLEAN, DIRTY, INSPECTED}` если текущий статус ≠ `OUT_OF_ORDER`; роль `HOTEL_OWNER` — все переходы.

Для любой последовательности валидных переходов, конечный статус достижим. Для любой попытки невалидного перехода, операция SHALL быть отклонена и состояние не SHALL измениться.

**Validates: Requirements 5.10, 5.11, 5.13, 6.1, 6.2, 6.4, 6.5, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 10.2, 10.3, 10.4, 17.29, 17.31**

---

## Error Handling

### Категории ошибок и обработка

| Категория                                     | Источник                          | Ответ клиенту                                             | Аудит                                      |
| --------------------------------------------- | --------------------------------- | --------------------------------------------------------- | ------------------------------------------ |
| Валидация полей                               | Zod schema на входе Server Action | Локализованное поле-специфичное сообщение, HTTP 400       | Не пишется (uncritical)                    |
| Бизнес-инвариант (overlap, balance, capacity) | Доменная логика + DB constraints  | Локализованное сообщение, HTTP 422                        | Пишется как `*_FAILED` с outcome `FAILURE` |
| Авторизация (RBAC)                            | `requireRole`, RLS                | Локализованное «нет доступа», HTTP 403                    | Пишется (`AUTHZ_DENIED`, FAILURE)          |
| Аутентификация (lockout)                      | `assertNotLocked`                 | Унифицированное сообщение, HTTP 401                       | Пишется (`LOGIN_FAILED` / `LOGIN_LOCKED`)  |
| Rate limit                                    | `rateLimit`                       | HTTP 429 + `Retry-After`                                  | Пишется (`RATE_LIMIT_HIT`)                 |
| Idempotency conflict                          | `withIdempotency`                 | HTTP 409 + payload mismatch info                          | Не пишется                                 |
| Postgres serialization failure (40001)        | `txWithRetry`                     | Прозрачно retry до 3 раз; при исчерпании HTTP 503         | Пишется при исчерпании                     |
| EXCLUDE constraint violation (23P01)          | DB                                | Преобразуется в локализованное «нет доступности»          | Пишется как `RESERVATION_OVERLAP`          |
| Email provider failure                        | `email-send` worker               | Не виден клиенту; повтор по backoff                       | Пишется (`EMAIL_FAILED` после 5 попыток)   |
| Backup failure                                | backup workers                    | Не виден клиенту; alert SUPER_ADMIN                       | Пишется (`BACKUP_FAILED`)                  |
| Неожиданная ошибка                            | Любой uncaught throw              | Локализованное «временная ошибка», HTTP 500, sentry trace | Пишется как `UNEXPECTED_ERROR`             |

### Локализация ошибок

Каждое сообщение об ошибке имеет ключ в `messages/{ru,kk,en}.json`. Ошибочные ответы Server Action содержат:

```ts
type ActionError = {
  code: string;
  messageKey: string;
  params?: Record<string, unknown>;
};
```

Клиент рендерит через `t(error.messageKey, error.params)` — это закрывает Req 12.13 (резерв на ru) и общий принцип «локализованное сообщение об ошибке на текущем языке интерфейса пользователя» из всех Reqs.

### UI обработка (Req 14.15)

При ошибке загрузки данных страницы или блока — показ локализованного сообщения + кнопка «Повторить» (Retry). Контекст пользователя сохраняется (URL, выбор фильтров) — это естественно достигается за счёт RSC: ошибка не сносит client state.

```tsx
// apps/web/src/app/[hotelSlug]/error.tsx
"use client";
export default function Error({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const t = useTranslations("errors");
  return (
    <div role="alert" aria-live="polite">
      <p>{t("genericLoadError")}</p>
      <Button onClick={reset}>{t("retry")}</Button>
    </div>
  );
}
```

---

## Testing Strategy

### Двухуровневый подход

**Unit tests (Vitest):**

- Чистые функции: `formatMoney`, `parsePhone`, `pickApplicableRatePlan`, `maskEmail`, `computeFolioBalance`.
- Server Actions с замоканным Prisma — конкретные сценарии, edge cases, error paths.
- React компоненты — рендеринг с разными props, snapshot tests на критичные UI (Booking_Grid block layout).

**Property-Based Tests (fast-check):**

- 13 properties из §20.
- Минимум 100 итераций на property (`fc.assert(prop, { numRuns: 100 })`).
- Тесты, проверяющие DB-инварианты (P1 RLS, P2 EXCLUDE, P7 audit trigger), запускаются против реальной PostgreSQL в `testcontainers-node`.
- Тесты чистой логики (P3, P4, P11, P12, P13) — на in-memory модели.

**Integration tests:**

- Полный happy path Walk_In, Booking_Engine submit → confirm, Folio reopen — через Playwright/Vitest с реальной DB.
- Email pipeline в `EMAIL_TEST_MODE=true` — проверка что outbox создан, статус `SENT`, шаблон рендерится без ошибок.
- Backup create + verify — pg-boss job triggered, `BackupSnapshotMeta` записан, sha256 сравнивается.

**E2E (Playwright):**

- Booking_Grid: создание брони drag-select, перенос с конфликтом и без, отмена.
- Booking_Engine: search → submit → email link click → confirm.
- Onboarding_Wizard: 5 шагов от пустого тенанта до готовой шахматки.
- Mobile housekeeper flow на viewport 360×640.

**Performance & A11y (CI gates):**

- Lighthouse CI на ключевых страницах: LCP ≤ 2.5s, INP ≤ 200ms (Req 14.8, 14.9, 17.18).
- `@axe-core/playwright` на каждой странице — проверка WCAG 2.1 AA (Req 14.10).
- Booking_Grid render benchmark: 200 rooms × 30 days, target ≤ 2.5s (Req 4.12).
- API p95 benchmarks через `k6` или `autocannon` против staging инсталляции.

### Property test configuration

```ts
// tests/pbt/setup.ts
import fc from "fast-check";
fc.configureGlobal({ numRuns: 100, verbose: 1 });

// Feature: hotel-pms, Property 2: No-overlap invariant
test("no two active reservations overlap on the same room", async () => {
  await fc.assert(
    fc.asyncProperty(
      arbReservationSet({ minSize: 2, maxSize: 50 }),
      async (reservations) => {
        const tenant = await createTenantWithRooms();
        for (const r of reservations) {
          try {
            await createReservation(tenant.id, r);
          } catch (e) {
            if (!(e instanceof OverlapError)) throw e;
          }
        }
        const overlaps = await findOverlapsInDb(tenant.id);
        return overlaps.length === 0;
      },
    ),
    { numRuns: 100 },
  );
});
```

### Coverage targets

- Unit + integration line coverage ≥ 80% для `apps/web/src/lib/**` и `packages/db/src/**`.
- All 13 properties pass with `numRuns: 100` in CI.
- Все Server Actions покрыты как минимум одним unit или integration тестом по успешному пути.

---

## Risks and Tradeoffs

| #   | Risk                                                                                                                                                                                                                     | Mitigation                                                                                                                                                                                | Open question                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **pg-boss vs BullMQ.** pg-boss использует ту же БД — на высокой нагрузке может конкурировать за connections с приложением. BullMQ на Redis быстрее, но добавляет Redis в стек.                                           | v1: pg-boss — простота важнее. Лимит teamSize=4 на queue, отдельный connection pool.                                                                                                      | На каком RPS pg-boss станет узким местом? Бенчмарк: при 50 RPS на тенанта (Req 22.7) и 1000 тенантов — теоретически 50k RPS. Нужен load test, чтобы решить, переезжать ли в v1.5. |
| 2   | **Resend vs SES vs SMTP.** Resend — DX-friendly, но vendor lock и ценник. SES — дёшево, но AWS deps и сложнее заводить. SMTP — гибко, но требует проверенного провайдера и DKIM/SPF.                                     | Provider abstraction (§14.4) — переключение через ENV. v1 default = Resend, fallback = SMTP через любой провайдер с SMTP API (Mailgun, Postmark).                                         | Какие SMTP-релеи доступны в РК с приемлемой deliverability?                                                                                                                       |
| 3   | **Vercel vs self-host для воркеров.** Vercel Cron + serverless functions подходит для коротких задач, но не для долгоживущего pg-boss клиента.                                                                           | `apps/web` — на Vercel. `apps/workers` — Fly.io / Railway / любой Node-host с автореcтартом. Альтернатива: Vercel Background Functions, но ограничение 60 секунд исключает крупные jobs.  | Готовы ли мы к двум cloud провайдерам в v1?                                                                                                                                       |
| 4   | **Cloudflare Turnstile vs hCaptcha.** Turnstile — невидимый, бесплатный, но требует Cloudflare аккаунта. hCaptcha — видимый challenge, бесплатно до лимита.                                                              | v1: Turnstile (Req явно допускает оба). Запасной hCaptcha-провайдер абстрагирован.                                                                                                        | Имеет ли смысл сделать выбор пер-тенант? Скорее всего нет, унифицируем для SaaS.                                                                                                  |
| 5   | **pg-boss missed schedules.** Если worker оффлайн >> cron-интервала, накопится отложенная работа.                                                                                                                        | `provisional-expire`, `pii-anonymize` идемпотентны и фильтруют по condition'ам — догоняют сами. `backup-create-meta` — критичный, мониторинг + alert.                                     | Нужен ли «catch-up» runbook для случая 24+ часов downtime workers?                                                                                                                |
| 6   | **Long polling vs SSE.** Long polling — простой, работает за прокси и CDN. SSE — эффективнее, но сложнее на масштабе (state per connection).                                                                             | v1: long polling каждые 5 секунд. v1.5: оценить переход на SSE если RPS на /poll становится значимым.                                                                                     | Какой % CPU/memory тратится на /poll при 1000 одновременных тенантов? Замерить в нагрузке.                                                                                        |
| 7   | **KZ data residency для бэкапов.** Закон РК «О персональных данных» допускает трансграничную передачу с ограничениями. Хранение бэкапов в S3 за пределами РК требует AES-256 и ключей в защищённом хранилище (Req 20.9). | Используем S3-совместимое хранилище в РК (например, Cloud.kz, PS.kz) если доступно. Иначе — AES-256 + KMS в Cloudflare R2 / AWS S3 с шифрованием.                                         | Доступен ли managed PostgreSQL **внутри РК** с PITR? Если нет — запасной план: self-host PG в РК + WAL-G в локальный S3.                                                          |
| 8   | **EXCLUDE constraint и партицирование.** При партицировании Reservation по тенантам/датам EXCLUDE становится сложнее (per-partition vs global).                                                                          | v1: единая таблица Reservation. Партицирование — только AuditLog.                                                                                                                         | На каком объёме Reservation нужно партицирование? 100M? Замерить.                                                                                                                 |
| 9   | **Прозрачность RLS для разработки.** RLS легко забыть отключить при миграциях, что даст false sense of safety.                                                                                                           | Отдельные DB-роли: `hotel_pms_app` (с RLS), `hotel_pms_admin` (без RLS, только для миграций), `hotel_pms_worker` (с RLS). CI lint проверяет, что PrismaClient использует только app-роль. | Нужны ли отдельные роли для read-only reporting?                                                                                                                                  |
| 10  | **Banker's rounding + Decimal в JS.** `Decimal.js` поддерживает HALF_EVEN, но JSON-сериализация может терять precision. Prisma возвращает Decimal как `Prisma.Decimal`, не number.                                       | Все денежные значения — `Prisma.Decimal` end-to-end. JSON-сериализация — кастом `superjson` или Prisma extension. Property test P12 покрывает round-trip.                                 | Поддерживает ли `react-email` Decimal в шаблонах? Если нет — форматируем на сервере перед передачей в шаблон.                                                                     |
| 11  | **Booking_Engine widget cross-origin.** Iframe + parent communication, плюс CSP отеля может блокировать iframe.                                                                                                          | Документируем рекомендуемый CSP в onboarding. Альтернатива: server-side render через oEmbed.                                                                                              | Поддерживать ли «native widget» (без iframe) в v1.5?                                                                                                                              |
| 12  | **PROVISIONAL слот блокирует Room на 30 минут.** Бот может массово создавать PROVISIONAL и блокировать инвентарь.                                                                                                        | Rate limit 60/60s по IP (Req 17.23) + Turnstile на форме submit. Email-уровневый лимит 10/час (Req 19.23) ограничивает повторное использование одного email.                              | Нужно ли сократить TTL до 15 минут для популярных дат? Параметризовать?                                                                                                           |
| 13  | **PII export в JSON.** Экспорт за 5 секунд (Req 21.2) для одного Guest с историей.                                                                                                                                       | Один SELECT с JOIN'ами, индексы по `(tenantId, guestId)`.                                                                                                                                 | Нужен ли rate limit на экспорт PII (предотвратить инсайдер-злоупотребление)?                                                                                                      |

---

## Open Questions

1. **Managed PostgreSQL with KZ residency.** Доступен ли managed PostgreSQL с PITR внутри РК (Cloud.kz, PS.kz, Yandex Cloud KZ)? От ответа зависит выбор: managed vs self-host + WAL-G.
2. **Backup storage location.** S3-провайдер в РК vs AES-256-зашифрованный Cloudflare R2 / AWS S3. Юридическая консультация по «О персональных данных».
3. **Worker hosting.** Fly.io vs Railway vs Self-host — по цене и SLA. Влияет на DR-плейбук.
4. **Domain strategy.** `app.hotelpms.kz/{slug}` (path-based, проще DNS) vs `{slug}.app.hotelpms.kz` (subdomain-based, чище URL). Оба работают, но влияет на SSL (wildcard vs per-tenant).
5. **Email DKIM/SPF per-tenant.** Booking_Confirmation идёт от SaaS-домена или от собственного домена отеля? v1 — SaaS-домен (проще), v1.5 — кастомный домен через Resend domain authentication.
6. **Currency support.** v1 — только KZT. Стоит ли заранее сделать `currency` поле на Tenant и Charge / Payment, или это YAGNI?
7. **Audit log retention beyond 365 days.** Архивация в холодное хранилище vs физическое удаление. Юридические требования РК?
