# Implementation Plan

## Overview

План реализации многоарендной SaaS Hotel PMS для рынка Казахстана. Объём v1: 23 функциональных и нефункциональных требования из `requirements.md`, архитектура и схема данных из `design.md`. Стек: Next.js 14 (App Router) + TypeScript, PostgreSQL + Prisma + RLS, NextAuth.js v5, pg-boss для фоновых задач, Resend/SMTP для транзакционных писем, Cloudflare Turnstile для защиты публичных гостевых форм, shadcn/ui + Tailwind + next-intl. Корректность поведения проверяется property-based testing на 13 свойствах (P1–P13). Каждая задача ниже выполнима за один фокусный сеанс и трассируется на конкретные требования.

План разбит на 21 фазу (0–20). Фазы 0–3 закладывают фундамент (monorepo, БД с RLS и EXCLUDE, мультиарендность, базовые CRUD). Фазы 4–11 строят домен (Reservation, Walk-in, Folio, Housekeeping, Booking_Engine, Onboarding, Email, Reports). Фазы 12–17 покрывают UI, аудит, фоновые воркеры, PII, бэкапы и observability. Фазы 18–20 — гарантии корректности (PBT на 13 свойствах), end-to-end сценарии и деплой.

## Tasks

### 0. Foundation

- [x] 0.1. Создать pnpm monorepo с workspaces `apps/web`, `apps/workers`, `packages/db`, `packages/shared`, `packages/embed`.
  - `pnpm-workspace.yaml`, `package.json` корня, `turbo.json` для пайплайнов.
  - Acceptance: `pnpm install` отрабатывает, `turbo run build --dry` показывает граф.
- [x] 0.2. Инициализировать Next.js 14 в `apps/web` (App Router, TypeScript strict, ESLint, Prettier, Tailwind).
  - Acceptance: `pnpm --filter web dev` поднимает заглушечную страницу.
- [x] 0.3. Инициализировать `apps/workers` как чистый Node-проект на TypeScript с tsx/tsup.
  - Acceptance: `pnpm --filter workers dev` запускает no-op процесс с graceful shutdown.
- [x] 0.4. Инициализировать `packages/db` с Prisma и пустым `schema.prisma`, подключённым к PostgreSQL через переменную `DATABASE_URL`.
  - Acceptance: `pnpm --filter db prisma migrate dev --create-only` создаёт пустую миграцию.
- [x] 0.5. Инициализировать `packages/shared` с zod, типами домена и утилитами `money.ts`, `date.ts`.
  - Acceptance: пакет подключается из `apps/web` и `apps/workers`.
- [x] 0.6. Настроить базовый CI (GitHub Actions): lint, typecheck, prisma validate, build на pull-request.
  - Acceptance: workflow проходит на тривиальном PR.
- [x] 0.7. Настроить Husky + lint-staged для pre-commit lint/typecheck.
  - Acceptance: коммит с ошибкой типизации блокируется.
- [x] 0.8. Сконфигурировать `next/font` Inter (latin + cyrillic) и базовый Tailwind theme.
  - _Requirements: 14.1_

### 1. Database & migrations

- [x] 1.1. Описать в `schema.prisma` все модели согласно design.md §5: Tenant, User, Invitation, SubscriptionPlan, RoomType, Room, RatePlan, Guest, Reservation, ReservationChangeLog, Folio, Charge, Payment, HousekeepingStatusHistory, AuditLog, EmailOutbox, BackupSnapshotMeta, RateLimitBucket, LoginAttempt, IdempotencyKey.
  - Используй `Decimal(15,2)` для денежных полей и UTC timestamps.
  - Acceptance: `prisma generate` отрабатывает без ошибок, `prisma validate` чисто.
  - _Requirements: 5.1, 7.1, 8.1, 9.1, 11.1, 11.4, 13.2_
- [x] 1.2. Сгенерировать первую миграцию `0001_init` (структура таблиц без custom-SQL).
  - Acceptance: `prisma migrate dev` применяет миграцию к локальной БД.
- [x] 1.3. Написать миграцию `0002_exclude_constraints` с `CREATE EXTENSION btree_gist` и `EXCLUDE USING gist` на Reservation для `(roomId, daterange(checkInDate, checkOutDate, '[)'))` при статусе IN (`BOOKED`, `CHECKED_IN`, `PROVISIONAL`).
  - Включить `tenantId` в condition.
  - Acceptance: попытка вставить пересекающиеся брони на один Room возвращает `exclusion_violation`.
  - _Requirements: 5.4, 5.9, 5.14, 17.8, 17.14_
- [x] 1.4. Добавить partial unique indexes:
  - `Room (tenantId, number) WHERE deletedAt IS NULL`
  - `RoomType (tenantId, code) WHERE deletedAt IS NULL`
  - `Tenant (slug)` глобально
  - `Invitation (tenantId, email) WHERE status = 'PENDING'`
  - Acceptance: дубль в активных записях блокируется, soft-deleted дубль допустим.
  - _Requirements: 1.5, 3.3, 3.7, 19.14_
- [x] 1.5. Написать миграцию `0003_audit_immutable` — PL/pgSQL trigger `audit_log_immutable()` на BEFORE UPDATE/DELETE c `RAISE EXCEPTION`.
  - Acceptance: `UPDATE audit_log SET ...` бросает исключение в psql.
  - _Requirements: 13.7_
- [x] 1.6. Написать миграцию `0004_folio_writability` — trigger, запрещающий вставку Charge/Payment в Folio со state IN (`CLOSED`, `CLOSED_FINAL`).
  - Acceptance: попытка добавить charge в закрытый Folio возвращает ошибку.
  - _Requirements: 6.7, 6.8, 9.17_
- [x] 1.7. Написать миграцию `0005_rls` — `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` и политики `tenant_id = current_setting('app.current_tenant_id')::uuid` на всех tenant-scoped таблицах.
  - Acceptance: SELECT без `SET LOCAL app.current_tenant_id` возвращает 0 строк.
  - _Requirements: 1.5, 1.6, 1.8, 1.9, 1.10_
- [x] 1.8. Написать миграцию `0006_audit_partitioning` — превратить AuditLog в partitioned table по месяцам (`PARTITION BY RANGE (created_at)`), создать партиции на 12 месяцев вперёд + функцию `create_audit_partition(month)`.
  - Acceptance: новая запись AuditLog уходит в партицию текущего месяца.
  - _Requirements: 13.6_
- [x] 1.9. Написать миграцию `0007_indexes` со всеми индексами из design.md §18.3 (Reservation × 3, RatePlan, Guest × 3, AuditLog × 3, Charge × 2, Payment, EmailOutbox, LoginAttempt, RateLimitBucket).
  - Acceptance: `EXPLAIN` для query Booking_Grid 14 дней показывает Index Scan.
  - _Requirements: 22.2–22.6_
- [x] 1.10. Подготовить seed-скрипт `packages/db/src/seed.ts` для локальной разработки: один тенант, один HOTEL_OWNER, 5 Room_Type, 30 Room, базовый Rate_Plan на год.
  - Acceptance: `pnpm --filter db seed` создаёт рабочее окружение.

### 2. Multi-tenancy & auth

- [x] 2.1. Реализовать Prisma extension в `packages/db/src/client.ts`, который перед каждым запросом выполняет `SET LOCAL app.current_tenant_id = $1` из переданного контекста.
  - Acceptance: запрос без tenantId в контексте отклоняется по RLS; с tenantId возвращает только записи этого тенанта.
  - _Requirements: 1.6, 1.9, 1.10_
- [x] 2.2. Реализовать `apps/web/src/middleware.ts` Tenant_Resolver: парсит `hotelSlug` из path, резолвит Tenant, кладёт в headers / async-local-storage для Server Components и Server Actions.
  - Acceptance: запрос на несуществующий slug отдаёт 404 без раскрытия других тенантов.
  - _Requirements: 1.1, 1.2_
- [x] 2.3. Подключить NextAuth.js v5 (Auth.js) с Credentials provider и bcrypt cost 12, JWT в httpOnly cookie на 8 часов.
  - Acceptance: успешный вход создаёт сессию, выход её удаляет.
  - _Requirements: 2.1, 2.2, 2.3_
- [x] 2.4. Реализовать LoginAttempt-учёт и lockout: 5 неудач за 15 минут блокируют login на 15 минут.
  - Acceptance: 6-я попытка отклоняется даже с верным паролем.
  - _Requirements: 2.13_
- [x] 2.5. Реализовать единое локализованное сообщение об ошибке логина без указания конкретного поля.
  - Acceptance: ответ одинаковый для неверного email и неверного пароля.
  - _Requirements: 2.12_
- [x] 2.6. Реализовать `requireRole` декоратор для Server Actions (SUPER_ADMIN | HOTEL_OWNER | RECEPTIONIST | HOUSEKEEPER), а также проверки cross-tenant access.
  - Acceptance: Server Action без подходящей роли возвращает локализованную ошибку доступа.
  - _Requirements: 2.4–2.11_
- [x] 2.7. Реализовать sliding refresh JWT при активности и редирект на `/login` с сохранением `returnTo` URL.
  - Acceptance: истечение сессии возвращает на login, после login происходит redirect на исходный URL.
  - _Requirements: 2.9, 2.10_
- [x] 2.8. Реализовать страницу регистрации тенанта (`/register-tenant`) с валидацией Hotel_Slug по регулярному выражению из Req 1.5 и проверкой занятости slug/email.
  - Acceptance: невалидный или занятый slug отклоняется с локализованной ошибкой.
  - _Requirements: 1.5, 1.6, 11.1, 11.3_
- [x] 2.9. При создании тенанта автоматически заводится первый HOTEL_OWNER и пять флагов Setup_Progress = false.
  - _Requirements: 11.2, 18.1, 18.2_
- [x] 2.10. Реализовать переключатель темы и языка на неаутентифицированных экранах (login, register, public).
  - _Requirements: 12.6_

### 3. Domain CRUD

- [x] 3.1. Server Actions для Room_Type: create / update / delete с soft-delete, валидацией кода (1–32 ASCII), мультиязычных названий и описания.
  - Acceptance: попытка удалить Room_Type, на который ссылается Room, отклоняется.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.9, 3.10_
- [x] 3.2. Server Actions для Room: create / update / delete с soft-delete, проверкой уникальности номера и инициализацией Housekeeping_Status = `CLEAN`.
  - Acceptance: повторный номер блокируется; soft-deleted Room остаётся в истории.
  - _Requirements: 3.5, 3.6, 3.7, 3.8, 3.9, 3.11_
- [x] 3.3. Server Actions для Rate_Plan: create / update / delete с проверкой диапазона (≤365 дней, цена 0.01–999 999 999.99 KZT, 2 знака).
  - Acceptance: невалидный диапазон или цена отклоняется.
  - _Requirements: 8.1, 8.2, 8.3_
- [x] 3.4. Server Actions для Guest: create / update с валидацией ФИО (1–100), документа (1–32), телефона E.164 `^\+[1-9]\d{6,14}$`, email RFC 5322, даты рождения (1900-01-01..сегодня).
  - Acceptance: каждое нарушение возвращает локализованную ошибку, состояние не меняется.
  - _Requirements: 7.1, 7.3–7.7, 7.8_
- [x] 3.5. Поиск Guest по ФИО или телефону в пределах текущего тенанта с пагинацией.
  - Acceptance: поиск по соседнему тенанту возвращает пусто.
  - _Requirements: 7.2, 7.3_
- [x] 3.6. UI-страницы `/{hotelSlug}/rooms`, `/{hotelSlug}/rates`, `/{hotelSlug}/guests` на shadcn/ui с формами и таблицами.
  - _Requirements: 14.1, 14.5, 14.6_
- [x] 3.7. Server Actions и UI для Subscription_Plan на стороне SUPER_ADMIN: list, edit, assign к тенанту.
  - Acceptance: SUPER_ADMIN может изменить план тенанта; HOTEL_OWNER не может.
  - _Requirements: 11.4, 11.5, 11.6_
- [x] 3.8. Включить enforcement лимита Room из Subscription_Plan при создании Room.
  - Acceptance: создание Room сверх лимита блокируется с локализованным предупреждением.
  - _Requirements: 11.5_

### 4. Reservation_Service & Booking_Grid

- [x] 4.1. Server Action `createReservation` с проверкой Stay_Date semantics `[checkIn, checkOut)` и идемпотентностью по `Idempotency-Key`.
  - Acceptance: повторный вызов с тем же ключом возвращает первый результат.
  - _Requirements: 5.2, 5.3, 5.5, 5.6, 5.7_
- [x] 4.2. Обработка `exclusion_violation` от EXCLUDE constraint как локализованной ошибки пересечения.
  - Acceptance: параллельные вставки на один Room и пересекающийся диапазон → одна успешна, вторая получает локализованную ошибку.
  - _Requirements: 5.4, 5.9_
- [x] 4.3. Server Action `updateReservation` для дат и Room с повторной проверкой пересечений (исключая саму запись) и блокировкой правок CHECKED_OUT/CANCELLED (кроме notes).
  - _Requirements: 5.8, 5.9, 5.11_
- [x] 4.4. Server Action `cancelReservation` с записью cancelledAt / cancelledBy и переходом в CANCELLED.
  - _Requirements: 5.10_
- [x] 4.5. Реализация ReservationChangeLog для событий `CREATE`, `UPDATE_DATES`, `UPDATE_ROOM`, `UPDATE_GUEST`, `UPDATE_NOTES`, `CANCEL`, `CHECK_IN`, `CHECK_OUT`, `MARK_NO_SHOW`, `CONFIRM`, `EXPIRE`, `REOPEN_FOLIO`, `ADD_CHARGE`, `REVERSE_CHARGE`, `REVERSE_PAYMENT`.
  - Acceptance: каждая бизнес-операция вставляет запись в той же транзакции.
  - _Requirements: 5.12_
- [x] 4.6. Booking_Grid Server Component, грузит Reservation за выбранный диапазон одного тенанта.
  - Acceptance: 14-дневная сетка для 200 Room рендерится p95 ≤ 1с на эталонном клиенте.
  - _Requirements: 4.1–4.5, 4.11, 4.12_
- [x] 4.7. Booking_Grid client interactive layer: virtualization через `@tanstack/react-virtual`, выделение пустых ячеек, цветовая кодировка статусов, индикатор Housekeeping_Status, индикатор PROVISIONAL «ожидает подтверждения».
  - _Requirements: 4.5, 4.6, 5.14, 10.6_
- [x] 4.8. Drag-and-drop через `@dnd-kit/core` с поддержкой клавиатуры и серверной валидацией: при конфликте откат блока в исходную позицию.
  - _Requirements: 4.7, 4.8, 4.9_
- [x] 4.9. Long-polling `/api/grid` с ETag каждые 5 секунд для real-time обновлений.
  - _Requirements: 4.10, 17.21, 10.7_
- [x] 4.10. Карточка Reservation `/{hotelSlug}/reservations/[id]` с историей изменений.

### 5. Check-in / Check-out / Walk-in / NO_SHOW / Folio reopen

- [x] 5.1. Server Action `checkIn` с проверкой статуса = `BOOKED` и наличия Room, записью `CHECKED_IN` и timestamp в часовом поясе тенанта.
  - _Requirements: 6.1, 6.2, 6.3_
- [x] 5.2. Server Action `checkOut` с проверкой outstanding balance == 0 и переводом Housekeeping_Status в `DIRTY`.
  - _Requirements: 6.4, 6.5, 6.6, 6.7_
- [x] 5.3. Server Action `markNoShow`, доступная только при просрочке заезда на 24 часа.
  - _Requirements: 6.9_
- [x] 5.4. Server Action `walkIn` — атомарная транзакция: Guest (новый или существующий) + Reservation + CHECKED_IN + Folio + расчёт цены + audit + предупреждение если Housekeeping_Status ≠ CLEAN/INSPECTED.
  - Acceptance: при сбое любой подоперации вся транзакция откатывается, Guest не остаётся.
  - _Requirements: 16.1–16.9_
- [x] 5.5. Server Action `reopenFolio` для HOTEL_OWNER в окне 24 часа после CHECKED_OUT с обязательной причиной 1–500 символов.
  - Acceptance: попытка после 24 часов или без причины — отклонение.
  - _Requirements: 6.10–6.13_
- [x] 5.6. Server Action `closeFolioAgain` для повторного закрытия REOPENED Folio при нулевом остатке.
  - _Requirements: 6.14, 6.15_
- [x] 5.7. UI-кнопки Check-in / Check-out / NO_SHOW / Walk-in / Reopen на карточке Reservation и в Booking_Grid.

### 6. Pricing_Service & Folio

- [x] 6.1. Реализовать `Pricing_Service.calculate(reservation)`: сумма применимых Rate_Plan по Stay_Date с tie-breaker (более поздний `createdAt`, затем меньший `rate_plan_id`).
  - Acceptance: повторный вызов на тех же входах даёт идентичный результат.
  - _Requirements: 8.4, 8.5, 8.6_
- [x] 6.2. Обработать сценарий «нет применимого Rate_Plan на Stay_Date»: пометить Reservation как `needsManualPricing`, total = 0.00 KZT, индикатор в UI.
  - _Requirements: 8.7, 8.8_
- [x] 6.3. Утилита `formatKzt(amount)` с неразрывным пробелом-разделителем тысяч и парный `parseKzt`.
  - _Requirements: 8.9, 12.9_
- [x] 6.4. Автоматическое создание Folio при создании Reservation в той же транзакции (initial balance 0.00 KZT, state=OPEN).
  - _Requirements: 9.1_
- [x] 6.5. Запись начислений LODGING по Stay_Date после расчёта Pricing_Service с banker's rounding.
  - _Requirements: 9.2_
- [x] 6.6. Server Action `addAdHocCharge` с категорией `LODGING|FOOD_BEVERAGE|OTHER`, валидацией суммы, названия и опционального примечания.
  - _Requirements: 9.15, 9.16, 9.17_
- [x] 6.7. Server Action `registerPayment` (CASH/CARD/BANK_TRANSFER/KASPI) с предзаполнением остатка и валидацией суммы.
  - _Requirements: 9.3, 9.4, 9.10, 9.12_
- [x] 6.8. Поле `kaspiReference` (≤64 символов) для метода `KASPI`.
  - _Requirements: 9.8, 9.9_
- [x] 6.9. Контроль суммы оплат ≤ суммы начислений с локализованным сообщением о максимально допустимой оплате.
  - _Requirements: 9.11_
- [x] 6.10. Server Action `reversePayment` для HOTEL_OWNER, частичное сторно с обязательной причиной 1–500 символов и ссылкой на исходный payment_id.
  - _Requirements: 9.7, 9.18, 9.19_
- [x] 6.11. Server Action `reverseCharge` для HOTEL_OWNER, частичное сторно с теми же ограничениями и ссылкой на исходный charge_id.
  - _Requirements: 9.20, 9.21, 9.22_
- [x] 6.12. Расчёт outstanding balance через VIEW или функцию `folioBalance(folioId)` с двумя десятичными знаками.
  - _Requirements: 9.5_
- [x] 6.13. UI карточки Folio с историей оплат, разбивкой по методам и непогашенным остатком.
  - _Requirements: 9.13, 9.14_
- [x] 6.14. Запрет физического удаления Payment (только сторно).
  - _Requirements: 9.6_

### 7. Housekeeping

- [x] 7.1. Mobile-first страница `/{hotelSlug}/housekeeping` со списком Room и текущим Housekeeping_Status.
  - _Requirements: 10.1, 14.6, 14.7_
- [x] 7.2. Server Action для перевода Housekeeping_Status (`CLEAN`, `DIRTY`, `INSPECTED`) ролью HOUSEKEEPER.
  - _Requirements: 10.2_
- [x] 7.3. Запрет HOUSEKEEPER на работу с Room в `OUT_OF_ORDER` и установку этого статуса; разрешение только HOTEL_OWNER.
  - _Requirements: 10.3, 10.4_
- [x] 7.4. Валидация enum Housekeeping_Status на стороне сервера.
  - _Requirements: 10.5_
- [x] 7.5. Логирование изменений Housekeeping_Status в HousekeepingStatusHistory + AuditLog.
  - _Requirements: 13.1_
- [x] 7.6. Распространение изменений в Booking_Grid через polling в течение 5 секунд.
  - _Requirements: 10.6, 10.7_

### 8. Booking_Engine + Email confirmation flow

- [x] 8.1. Public route group `/(public)/book/[hotelSlug]/...` без NextAuth-сессии.
  - _Requirements: 17.5_
- [x] 8.2. Форма поиска с валидацией (даты, число гостей 1–10, число номеров 1–5).
  - _Requirements: 17.6, 17.7_
- [x] 8.3. Функция `availabilityForRoomType(tenant, roomTypeId, range)`: проверка наличия Rate_Plan на каждую Stay_Date и подсчёт свободных Room без пересечений в `BOOKED|CHECKED_IN|CHECKED_OUT|PROVISIONAL` и без `OUT_OF_ORDER`.
  - _Requirements: 17.8, 17.10_
- [x] 8.4. Список результатов с локализованными названием/описанием Room_Type, базовой вместимостью, типом кровати и итоговой ценой.
  - _Requirements: 17.9_
- [x] 8.5. Форма данных гостя на оформление с теми же ограничениями, что в Req 7.
  - _Requirements: 17.11, 17.12_
- [x] 8.6. Server Action `submitBooking`: атомарно подтянуть/создать Guest, выбрать Room (наименьший номер), создать PROVISIONAL Reservation с `bookingSource = BOOKING_ENGINE`, создать Folio, рассчитать стоимость, создать Reservation_Confirmation_Token (≥256 бит, TTL 30 минут), запостить EmailOutbox задачу `BOOKING_CONFIRMATION`.
  - _Requirements: 17.4, 17.13_
- [x] 8.7. Обработка race condition доступности через EXCLUDE и retry: если availability упал до 0 — отказ и предложение выбрать другой Room_Type.
  - _Requirements: 17.14, 17.15_
- [x] 8.8. Cloudflare Turnstile widget на формах поиска и оформления + серверная верификация результата.
  - _Requirements: 17.32, 17.33_
- [x] 8.9. Rate-limiting: PostgreSQL RateLimitBucket на скользящее окно 60 секунд / 60 запросов на IP.
  - _Requirements: 17.23, 17.24_
- [x] 8.10. Public confirmation route `/(public)/book/[hotelSlug]/confirm/[token]`: server action `confirmReservationByToken`, перевод PROVISIONAL → BOOKED в одной транзакции, фиксация `CONFIRM` в журнале и аудите.
  - _Requirements: 17.29, 17.30_
- [x] 8.11. Признак включённости Booking_Engine на тенанте (`ENABLED|DISABLED`, default `DISABLED`); UI настройки и Server Action для HOTEL_OWNER.
  - _Requirements: 17.26, 17.27, 17.28_
- [x] 8.12. Локализованная страница успеха с reservation_id, датами, Room_Type, итогом и контактом отеля.
  - _Requirements: 17.20_
- [x] 8.13. `MOBILE`-first вёрстка Booking_Engine, LCP ≤ 2.5 с, цели нажатия ≥ 44×44 px, WCAG 2.1 AA.
  - _Requirements: 17.17, 17.18, 17.19, 14.10_
- [x] 8.14. Embeddable widget bundle в `packages/embed`: esbuild-сборка JS-скрипта, который монтирует iframe `book.{rootDomain}/{hotelSlug}/widget`.
  - _Requirements: 17.5_
- [x] 8.15. Запрет публичного API Booking_Engine на возврат PII других Reservation/Guest и других тенантов (e2e-проверка фиксирует только агрегированные поля).
  - _Requirements: 17.22_

### 9. Onboarding_Wizard

- [x] 9.1. Маршрут `/{hotelSlug}/onboarding` с пятью шагами (`HOTEL_PROFILE`, `ROOM_TYPES`, `ROOMS`, `BASE_RATE_PLAN`, `STAFF_USERS`).
  - _Requirements: 18.3, 18.4_
- [x] 9.2. Шаг `HOTEL_PROFILE`: название, IANA timezone, язык по умолчанию, валюта KZT (read-only).
  - _Requirements: 18.5, 18.6_
- [x] 9.3. Шаг `ROOM_TYPES`: создание ≥1 Room_Type, допуск названия только на одном языке.
  - _Requirements: 18.7_
- [x] 9.4. Шаг `ROOMS` с режимом массового создания (диапазон до 200 номеров, этаж −5..200) одной транзакцией; rollback при первом конфликте.
  - _Requirements: 18.8, 18.9, 18.10, 18.11_
- [x] 9.5. Шаг `BASE_RATE_PLAN`: ≥1 Rate_Plan на ≥365 дней с фиксированной ценой.
  - _Requirements: 18.12_
- [x] 9.6. Шаг `STAFF_USERS`: 0–50 приглашений (RECEPTIONIST/HOUSEKEEPER); шаг можно пропустить.
  - _Requirements: 18.13_
- [x] 9.7. Переход между шагами ≤ 1 с, автоматический выход в дашборд при завершении 4 обязательных флагов.
  - _Requirements: 18.14, 18.15, 18.16, 18.17_
- [x] 9.8. Запись изменений Setup_Progress в AuditLog.
  - _Requirements: 18.18_

### 10. Email_Service

- [x] 10.1. Таблица EmailOutbox + Server-side helper `enqueueEmail(...)` пишет в той же транзакции, что и бизнес-операция.
  - _Requirements: 19.2, 19.3, 19.6_
- [x] 10.2. Worker `email-send` на pg-boss: dispatch по статусу `PENDING`, retry с задержкой 1/2/4/8/16 минут, после 5 неудач → `FAILED` без отката бизнес-операции.
  - _Requirements: 19.4, 19.5_
- [x] 10.3. Provider abstraction `EmailProvider` с реализациями `ResendProvider`, `SmtpProvider`, `TestModeProvider`.
  - _Requirements: 19.1, 19.29_
- [x] 10.4. React Email шаблоны Booking_Confirmation_Email и Staff_Invitation_Email на `ru/kk/en` с резервом на `ru`.
  - _Requirements: 19.7, 19.8, 19.10, 19.15_
- [x] 10.5. Booking_Confirmation_Email содержит ссылку подтверждения (Req 17 → §8.10) и метаинформацию.
  - _Requirements: 17.13, 19.10_
- [x] 10.6. Staff_Invitation_Email содержит ссылку `app.domain.com/{hotelSlug}/invite/{token}` и срок действия.
  - _Requirements: 19.13, 19.15_
- [x] 10.7. Server Action `inviteStaff` (HOTEL_OWNER): создание Invitation в одной транзакции с EmailOutbox задачей.
  - _Requirements: 19.12, 19.13, 19.14_
- [x] 10.8. Public страница `/{hotelSlug}/invite/[token]`: установка пароля 8–128, активация → User создан, Invitation `ACCEPTED`.
  - _Requirements: 19.16, 19.17, 19.18_
- [x] 10.9. Server Action `revokeInvitation` для PENDING приглашения; Email_Service не отправляет письма по REVOKED/ACCEPTED/EXPIRED.
  - _Requirements: 19.19, 19.20_
- [x] 10.10. Лимит 50 Staff_Invitation_Email на тенант / 24 часа и 10 Booking_Confirmation_Email на email-получателя / 1 час.
  - _Requirements: 19.21–19.24_
- [x] 10.11. Запрет вкладывать чужие токены/PII в письма; маскирование email в AuditLog (`i***@d***.kz`).
  - _Requirements: 19.25, 19.26, 19.27, 19.28_

### 11. Reports_Service

- [x] 11.1. Маршрут `/{hotelSlug}/reports/occupancy` и формула Occupancy с исключением `OUT_OF_ORDER` номеров и округлением до одного знака.
  - _Requirements: 15.4–15.6_
- [x] 11.2. Маршрут `/{hotelSlug}/reports/adr-revpar` с формулами ADR и RevPAR, banker's rounding, обработка нулевого знаменателя как `—`.
  - _Requirements: 15.7, 15.8_
- [x] 11.3. Маршрут `/{hotelSlug}/reports/daily-revenue` с разбивкой по `CASH/CARD/BANK_TRANSFER/KASPI` и учётом сторнирований.
  - _Requirements: 15.9_
- [x] 11.4. Маршрут `/{hotelSlug}/reports/shift` с интервалом ≤48 часов, разбивкой по методам оплаты для конкретного RECEPTIONIST.
  - _Requirements: 15.10, 15.11_
- [x] 11.5. Маршрут `/{hotelSlug}/reports/arrivals-departures` со списками заездов/выездов на дату.
  - _Requirements: 15.12_
- [x] 11.6. Валидация диапазона дат ≤366 календарных дней и группировки `DAY|MONTH`.
  - _Requirements: 15.4, 15.5_
- [x] 11.7. Доступ только HOTEL_OWNER (и SUPER_ADMIN на чтение); ограничение пределами тенанта.
  - _Requirements: 15.1, 15.2, 15.3_
- [x] 11.8. «Нет данных» — локализованное сообщение, не ошибка.
  - _Requirements: 15.13_
- [x] 11.9. Производительность ≤3с при 1000 Reservation × 200 Room.
  - _Requirements: 15.14_
- [x] 11.10. Экспорт CSV (UTF-8 + BOM) и XLSX с числовыми суммами с точкой.
  - _Requirements: 15.15_

### 12. UI / Design system

- [x] 12.1. Установить shadcn/ui с компонентами: Button, Input, Dialog, DropdownMenu, Toast, Sheet, Tabs, Tooltip, Skeleton, Calendar, Popover, Select, Checkbox, RadioGroup, Form, Table, Pagination.
  - _Requirements: 14.1_
- [x] 12.2. Дизайн-токены в `tailwind.config.ts`: цветовая палитра, статусные цвета Reservation_Status, типографика, радиусы, отступы.
  - _Requirements: 14.1_
- [x] 12.3. Поддержка тем `LIGHT/DARK` через `next-themes` с auto-detect `prefers-color-scheme`.
  - _Requirements: 14.2, 14.3, 14.4_
- [x] 12.4. Адаптивные раскладки `MOBILE` 360–767, `TABLET` 768–1023, `DESKTOP` ≥1024 с целями нажатия ≥ 44×44 px.
  - _Requirements: 14.5, 14.6, 14.7_
- [x] 12.5. Контраст ≥4.5:1 / 3:1, видимый focus, полное управление с клавиатуры, alt-тексты.
  - _Requirements: 14.10, 14.11, 14.12_
- [x] 12.6. Поддержка `prefers-reduced-motion: reduce` (анимации ≤80мс).
  - _Requirements: 14.13_
- [x] 12.7. Skeleton-индикаторы при ожидании ≥200мс и retry-блок при ошибке.
  - _Requirements: 14.14, 14.15_
- [x] 12.8. Подключить `next-intl` с локалями `ru/kk/en`, fallback на `ru`, переключатель языка через server action.
  - _Requirements: 12.1, 12.2, 12.3, 12.5, 12.13_
- [x] 12.9. Утилиты форматирования даты `ДД.ММ.ГГГГ`, времени `ЧЧ:ММ`, валидация IANA timezone.
  - _Requirements: 12.7, 12.8, 12.10, 12.11, 12.12_
- [x] 12.10. Перформанс: LCP ≤2.5с и INP ≤200мс на эталонном клиенте; web-vitals телеметрия в Sentry.
  - _Requirements: 14.8, 14.9_

### 13. Audit log

- [x] 13.1. Helper `withAudit(tx, event)` пишет AuditLog в той же транзакции; Prisma extension оборачивает все mutating Server Actions.
  - _Requirements: 13.3, 13.4_
- [x] 13.2. Полное перечисление событий из Req 13.1 + EMAIL_SENT/EMAIL_FAILED/PII_EXPORT/PII_ANONYMIZE/REOPEN_FOLIO/ADD_CHARGE/REVERSE_CHARGE/REVERSE_PAYMENT/CONFIRM/EXPIRE.
  - _Requirements: 13.1_
- [x] 13.3. Сохранение полей tenantId, userId|`SYSTEM`, eventType, entityId, ip, outcome, timestamp UTC ms.
  - _Requirements: 13.2_
- [x] 13.4. UI журнала аудита для HOTEL_OWNER с фильтрами (дата ≤365 дней, пользователь, тип события), сортировкой DESC, пагинацией 50.
  - _Requirements: 13.5_
- [x] 13.5. Тест на запрет UPDATE/DELETE через приложение и через прямой SQL (срабатывает trigger).
  - _Requirements: 13.7_
- [x] 13.6. Retention 365 дней — проверка наличия партиций.
  - _Requirements: 13.6_

### 14. Background workers

- [x] 14.1. Подключить pg-boss в `apps/workers`, настроить graceful shutdown и health endpoint.
- [x] 14.2. Worker `provisional-expire` (раз в минуту): сканирует PROVISIONAL Reservation с `provisionalUntil < now()`, переводит в CANCELLED одной транзакцией, пишет `EXPIRE` в ChangeLog и AuditLog (userId=`SYSTEM`).
  - _Requirements: 17.31_
- [x] 14.3. Worker `pii-anonymize` (раз в сутки): анонимизирует Guest без Reservation за последние 7 лет с момента CHECKED_OUT.
  - _Requirements: 21.10_
- [x] 14.4. Worker `backup-verify` (раз в месяц): берёт последний Backup_Snapshot, проверяет SHA-256, выполняет тестовый restore на эфемерный экземпляр, пишет результат в журнал.
  - _Requirements: 20.5, 20.7, 20.8_
- [x] 14.5. Worker `audit-archive` (опционально): перемещение партиций > 365 дней в холодное хранилище.
  - _Requirements: 13.6_
- [x] 14.6. Worker `idempotency-cleanup` (раз в час): удаление ключей старше 24 часов.
  - _Requirements: 5.2_

### 15. PII & data lifecycle

- [x] 15.1. Server Action `exportGuestPii(guestId)` (только HOTEL_OWNER): JSON UTF-8 со всеми атрибутами Guest и связанными Reservation (id + даты).
  - Acceptance: завершается ≤5с на эталонном сервере.
  - _Requirements: 21.1, 21.2, 21.4, 21.5_
- [x] 15.2. Функция `anonymizeGuest(guestId, byUserId)` в одной транзакции: плейсхолдеры `АНОНИМ-{guestId}`, обнуление email/phone, сохранение всех ссылок Reservation.
  - _Requirements: 21.3, 21.5, 21.8_
- [x] 15.3. Запрет передачи PII третьим сторонам кроме SMTP/API провайдера; конфиг провайдера на уровне SaaS.
  - _Requirements: 21.6, 19.1_
- [x] 15.4. Маскирование email в AuditLog и подавление PII в журналах приложения.
  - _Requirements: 21.9, 19.26, 19.28_
- [x] 15.5. Soft-delete Prisma middleware для Room/Room_Type, отдельный admin scope.
  - _Requirements: 23.1, 23.2, 23.3, 23.4_
- [x] 15.6. Запрет физического DELETE для Reservation, Folio, Charge, Payment, AuditLog, ReservationChangeLog.
  - _Requirements: 23.6_
- [x] 15.7. UI «Запрос на удаление гостя» в карточке Guest для HOTEL_OWNER с подтверждением.
  - _Requirements: 21.3_

### 16. Backups & DR

- [ ] 16.1. Включить managed PostgreSQL automated PITR (PITR window ≥7 дней).
  - _Requirements: 20.1, 20.3_
- [ ] 16.2. Настроить ежедневный logical dump в S3-совместимое хранилище с метаданными (BackupSnapshotMeta) и SHA-256.
  - _Requirements: 20.1, 20.2, 20.6_
- [ ] 16.3. Шифрование backup AES-256 при хранении за пределами РК; ключи в отдельном secrets-хранилище.
  - _Requirements: 20.9_
- [x] 16.4. Worker `backup-verify` (см. 14.4) включает тестовый restore с проверкой SHA-256.
  - _Requirements: 20.5, 20.7, 20.8_
- [x] 16.5. Уведомление SUPER_ADMIN об ошибке backup в течение 1 часа + автоматический повтор.
  - _Requirements: 20.10_
- [x] 16.6. UI `/admin/backups` для SUPER_ADMIN с журналом операций (фильтрация ≤365 дней, по `SUCCESS/FAILURE`).
  - _Requirements: 20.11_
- [x] 16.7. Документ Disaster Recovery: пошагово RTO ≤4 часов от инцидента до восстановления.
  - _Requirements: 20.4_

### 17. Performance & observability

- [ ] 17.1. Подключить Sentry/OpenTelemetry в Next.js и workers.
- [x] 17.2. Настроить экспорт p95 latency для критичных Server Actions (Booking_Grid, createReservation, Booking_Engine search/submit, регистрация оплаты, ad-hoc charge).
  - _Requirements: 22.2, 22.3, 22.4, 22.5, 22.6_
- [ ] 17.3. Алёрт SUPER_ADMIN при превышении p95 на устойчивом интервале ≥5 минут.
  - _Requirements: 22.9_
- [ ] 17.4. Нагрузочный тест k6 / artillery: 50 RPS на тенанта, 1000 одновременных активных тенантов.
  - _Requirements: 22.7, 22.8_
- [ ] 17.5. Web Vitals dashboard для отслеживания LCP/INP в production.
  - _Requirements: 14.8, 14.9_

### 18. Property-Based Testing harness

- [ ] 18.1. Настроить fast-check в `packages/shared` и подготовить общий fixture базы данных (test-tenant, test-rooms, test-rateplans).
  - Acceptance: тестовая БД пересоздаётся между тестами через transaction rollback.
- [ ] 18.2. Реализовать PBT P1 — Tenant Isolation Invariant.
  - Arbitraries: пары tenantId, query типы (read/write/delete) на доменные таблицы.
  - Fixture: два тенанта с пересекающимся набором сущностей.
  - Acceptance: 200 случайных проходов без ни одной утечки чужих данных; запрос без `app.current_tenant_id` отклонён БД.
  - _Requirements: 1.1, 1.3, 1.4, 1.7, 1.8, 1.9, 1.10_
- [ ] 18.3. Реализовать PBT P2 — No-Overlap Invariant.
  - Arbitraries: последовательности create/update/move Reservation на одном Room с произвольными датами.
  - Acceptance: после произвольной последовательности валидных операций нет двух пересекающихся Reservation в `BOOKED|CHECKED_IN|PROVISIONAL`; невалидные попытки получают exclusion violation.
  - _Requirements: 5.3, 5.4, 5.8, 5.9, 5.14, 4.7, 4.8, 16.5, 17.8, 17.14_
- [ ] 18.4. Реализовать PBT P3 — Folio Balance Equality.
  - Arbitraries: последовательности charges/reverses/payments/reverses произвольных сумм.
  - Acceptance: outstanding == Σcharges − Σreversedcharges − Σpayments + Σreversedpayments с точностью 0.01 KZT, banker's rounding.
  - _Requirements: 9.5, 9.7, 9.20, 8.4_
- [ ] 18.5. Реализовать PBT P4 — Folio Non-Negative Final Balance.
  - Arbitraries: операции, ведущие к CLOSE/REOPEN/CLOSE_FINAL.
  - Acceptance: при выходе в CLOSED/CLOSED_FINAL outstanding == 0; попытка оплаты сверх начислений отклоняется.
  - _Requirements: 6.4, 6.6, 6.14, 6.15, 9.11_
- [ ] 18.6. Реализовать PBT P5 — Booking_Source Determinism.
  - Arbitraries: выбор пути создания (FRONT_DESK | WALK_IN | BOOKING_ENGINE).
  - Acceptance: bookingSource соответствует пути и неизменяем.
  - _Requirements: 17.1, 17.2, 17.3, 17.4_
- [ ] 18.7. Реализовать PBT P6 — PROVISIONAL TTL.
  - Arbitraries: createdAt + симуляция времени.
  - Acceptance: provisional после `provisionalUntil + 1 минута` либо подтверждён (BOOKED), либо CANCELLED воркером.
  - _Requirements: 17.13, 17.29, 17.30, 17.31_
- [ ] 18.8. Реализовать PBT P7 — Audit-Or-Rollback.
  - Arbitraries: бизнес-операции с подсаженными сбоями (mock failure в одной из подоперций).
  - Acceptance: либо AuditLog запись существует и состояние применено, либо состояние не изменилось вовсе.
  - _Requirements: 13.3, 13.4, 13.7, 16.1, 16.8, 17.13, 17.15, 18.10_
- [ ] 18.9. Реализовать PBT P8 — Email Outbox-Or-Rollback.
  - Arbitraries: успешные и сбойные сценарии создания Direct_Booking / Invitation.
  - Acceptance: каждый успешный Direct_Booking с email имеет ровно одну EmailOutbox задачу `BOOKING_CONFIRMATION`; при сбое — нет ни записи бизнес-операции, ни задачи.
  - _Requirements: 19.2, 19.3, 19.5_
- [ ] 18.10. Реализовать PBT P9 — Anonymization Preserves Financial History.
  - Arbitraries: набор Reservation/Folio/Charge/Payment + вызов анонимизации.
  - Acceptance: после анонимизации финансовые суммы не изменились, ссылки `reservation.guestId` валидны.
  - _Requirements: 21.3, 21.8, 23.7_
- [ ] 18.11. Реализовать PBT P10 — Soft-Delete Invisibility.
  - Arbitraries: создание Room/RoomType + soft delete + запросы из Booking_Grid, Booking_Engine, Onboarding, Reports.
  - Acceptance: запись не появляется в результатах, но AuditLog ссылки разрешимы.
  - _Requirements: 23.1, 23.2, 23.3, 23.4, 23.6_
- [x] 18.12. Реализовать PBT P11 — Pricing Reproducibility & Determinism.
  - Arbitraries: набор Rate_Plan + Reservation одного Room_Type.
  - Acceptance: одинаковые входы → одинаковый totalAmount; tie-breaker детерминирован.
  - _Requirements: 8.4, 8.5, 8.6, 8.7_
- [x] 18.13. Реализовать PBT P12 — Money Rounding Consistency.
  - Arbitraries: денежные суммы ≤999 999 999.99 с разной точностью.
  - Acceptance: банковское округление до 0.01 KZT, round-trip `parseAmount(format(x)) === x`.
  - _Requirements: 8.1, 8.9, 9.2, 15.7, 15.8, 15.9, 15.10_
- [ ] 18.14. Реализовать PBT P13 — Reservation_Status Legality.
  - Arbitraries: последовательности переходов статусов из state machine.
  - Acceptance: разрешённые переходы применяются, запрещённые отклоняются без изменения состояния.
  - _Requirements: 5.10, 5.11, 5.13, 6.1, 6.2, 6.4, 6.5, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 10.2, 10.3, 10.4, 17.29, 17.31_

### 19. End-to-end & integration tests

- [ ] 19.1. Настроить Playwright и фикстуры (login, тестовый тенант).
- [ ] 19.2. E2E «создание Reservation на стойке» (drag, drop, форма, журнал).
  - _Requirements: 4.6, 4.7, 5.2_
- [ ] 19.3. E2E «walk-in за один клик».
  - _Requirements: 16.1, 16.7_
- [ ] 19.4. E2E «Booking_Engine: search → submit → email → confirm → BOOKED».
  - _Requirements: 17.13, 17.29_
- [ ] 19.5. E2E «check-out с реоткрытием Folio HOTEL_OWNER в окне 24 часа».
  - _Requirements: 6.10, 6.14_
- [ ] 19.6. E2E «Onboarding_Wizard от регистрации до первого Reservation».
  - _Requirements: 18.3, 18.15_
- [ ] 19.7. E2E «приглашение сотрудника + активация».
  - _Requirements: 19.13, 19.17_
- [ ] 19.8. Интеграционный тест RLS: cross-tenant запросы без `SET LOCAL` отклонены.
  - _Requirements: 1.6, 1.9_
- [ ] 19.9. Accessibility-снапшоты axe-core на ключевых экранах.
  - _Requirements: 14.10, 14.11, 14.12_

### 20. Deployment

- [x] 20.1. Подготовить Dockerfile для `apps/web` (multi-stage, standalone Next.js output).
- [x] 20.2. Подготовить Dockerfile для `apps/workers`.
- [x] 20.3. Конфигурация переменных окружения: `DATABASE_URL`, `NEXTAUTH_SECRET`, `RESEND_API_KEY`, `SMTP_*`, `TURNSTILE_SECRET`, `S3_BACKUP_*`, `SENTRY_DSN`, `BASE_DOMAIN`, `NODE_ENV`.
- [x] 20.4. CI/CD pipeline (GitHub Actions): lint → typecheck → unit + PBT (smoke) → migrate → deploy.
- [x] 20.5. Запуск миграций Prisma в release-step с lock'ом.
- [ ] 20.6. Деплой `apps/web` на Vercel (или Render) и `apps/workers` как контейнер на Render/Fly.io.
- [ ] 20.7. Поднять managed PostgreSQL (Neon/Supabase/RDS) с PITR ≥7 дней; настроить `DATABASE_URL` под пользователя с включённой RLS.
- [ ] 20.8. Настроить custom domain `app.{rootDomain}` и `book.{rootDomain}` с SSL.
- [ ] 20.9. Smoke-тесты после деплоя (login, создание тестовой Reservation, отправка тестового email через TestModeProvider в staging).
- [x] 20.10. Документ Runbook на инциденты: как остановить worker, как восстановиться из PITR/backup, как ротировать секреты.
  - _Requirements: 20.4_

## Task Dependency Graph

```json
{
  "waves": [
    {
      "wave": 1,
      "tasks": ["0.1", "0.2", "0.3", "0.4", "0.5", "0.6", "0.7", "0.8"]
    },
    {
      "wave": 2,
      "tasks": [
        "1.1",
        "1.2",
        "1.3",
        "1.4",
        "1.5",
        "1.6",
        "1.7",
        "1.8",
        "1.9",
        "1.10"
      ]
    },
    {
      "wave": 3,
      "tasks": [
        "2.1",
        "2.2",
        "2.3",
        "2.4",
        "2.5",
        "2.6",
        "2.7",
        "2.8",
        "2.9",
        "2.10"
      ]
    },
    {
      "wave": 4,
      "tasks": [
        "3.1",
        "3.2",
        "3.3",
        "3.4",
        "3.5",
        "3.6",
        "3.7",
        "3.8",
        "12.1",
        "12.2",
        "12.3",
        "12.4",
        "12.5",
        "12.6",
        "12.7",
        "12.8",
        "12.9",
        "12.10",
        "13.1",
        "13.2",
        "13.3",
        "13.4",
        "13.5",
        "13.6"
      ]
    },
    {
      "wave": 5,
      "tasks": [
        "4.1",
        "4.2",
        "4.3",
        "4.4",
        "4.5",
        "4.6",
        "4.7",
        "4.8",
        "4.9",
        "4.10",
        "5.1",
        "5.2",
        "5.3",
        "5.4",
        "5.5",
        "5.6",
        "5.7",
        "6.1",
        "6.2",
        "6.3",
        "6.4",
        "6.5",
        "6.6",
        "6.7",
        "6.8",
        "6.9",
        "6.10",
        "6.11",
        "6.12",
        "6.13",
        "6.14",
        "7.1",
        "7.2",
        "7.3",
        "7.4",
        "7.5",
        "7.6",
        "10.1",
        "10.2",
        "10.3",
        "10.4",
        "10.5",
        "10.6",
        "10.7",
        "10.8",
        "10.9",
        "10.10",
        "10.11"
      ]
    },
    {
      "wave": 6,
      "tasks": [
        "8.1",
        "8.2",
        "8.3",
        "8.4",
        "8.5",
        "8.6",
        "8.7",
        "8.8",
        "8.9",
        "8.10",
        "8.11",
        "8.12",
        "8.13",
        "8.14",
        "8.15",
        "9.1",
        "9.2",
        "9.3",
        "9.4",
        "9.5",
        "9.6",
        "9.7",
        "9.8",
        "11.1",
        "11.2",
        "11.3",
        "11.4",
        "11.5",
        "11.6",
        "11.7",
        "11.8",
        "11.9",
        "11.10",
        "14.1",
        "14.2",
        "14.3",
        "14.4",
        "14.5",
        "14.6",
        "15.1",
        "15.2",
        "15.3",
        "15.4",
        "15.5",
        "15.6",
        "15.7",
        "16.1",
        "16.2",
        "16.3",
        "16.4",
        "16.5",
        "16.6",
        "16.7",
        "17.1",
        "17.2",
        "17.3",
        "17.4",
        "17.5"
      ]
    },
    {
      "wave": 7,
      "tasks": [
        "18.1",
        "18.2",
        "18.3",
        "18.4",
        "18.5",
        "18.6",
        "18.7",
        "18.8",
        "18.9",
        "18.10",
        "18.11",
        "18.12",
        "18.13",
        "18.14",
        "19.1",
        "19.2",
        "19.3",
        "19.4",
        "19.5",
        "19.6",
        "19.7",
        "19.8",
        "19.9"
      ]
    },
    {
      "wave": 8,
      "tasks": [
        "20.1",
        "20.2",
        "20.3",
        "20.4",
        "20.5",
        "20.6",
        "20.7",
        "20.8",
        "20.9",
        "20.10"
      ]
    }
  ]
}
```

```mermaid
graph LR
    P0[0. Foundation] --> P1[1. Database & migrations]
    P1 --> P2[2. Multi-tenancy & auth]
    P2 --> P3[3. Domain CRUD]
    P3 --> P4[4. Reservation & Booking_Grid]
    P4 --> P5[5. Check-in / Check-out / Walk-in]
    P3 --> P6[6. Pricing & Folio]
    P5 --> P6
    P3 --> P7[7. Housekeeping]
    P4 --> P7
    P6 --> P8[8. Booking_Engine + Confirmation]
    P10 --> P8
    P3 --> P9[9. Onboarding_Wizard]
    P10[10. Email_Service] --> P9
    P1 --> P10
    P6 --> P11[11. Reports]
    P0 --> P12[12. UI / Design system]
    P12 --> P4
    P12 --> P8
    P12 --> P9
    P1 --> P13[13. Audit log]
    P13 --> P4
    P13 --> P5
    P13 --> P6
    P13 --> P8
    P10 --> P14[14. Workers]
    P8 --> P14
    P15[15. PII & lifecycle] --> P14
    P1 --> P15
    P1 --> P16[16. Backups & DR]
    P14 --> P16
    P4 --> P17[17. Perf & observability]
    P6 --> P17
    P8 --> P17
    P0 --> P18[18. PBT harness]
    P1 --> P18
    P4 --> P18
    P6 --> P18
    P8 --> P18
    P10 --> P18
    P15 --> P18
    P12 --> P19[19. E2E & integration]
    P8 --> P19
    P9 --> P19
    P10 --> P19
    P17 --> P20[20. Deployment]
    P18 --> P20
    P19 --> P20
    P16 --> P20
```

## Notes

- **Источники истины.** Требования (`requirements.md`) — что должна делать система; архитектура (`design.md`) — как именно. Любые расхождения — править соответствующий документ, не задачу.
- **Идемпотентность Server Actions.** Для всех POST-эндпоинтов с побочными эффектами (создание Reservation, оплата, подтверждение Booking_Engine) клиент шлёт `Idempotency-Key`; повторный запрос возвращает первый результат.
- **Транзакционность аудита.** Каждая мутация Server Action оборачивается helper-ом, который пишет AuditLog в той же транзакции. Если аудит не записан — бизнес-операция откатывается (Req 13.4).
- **PROVISIONAL держит слот.** Все проверки доступности и пересечений учитывают `PROVISIONAL` наравне с `BOOKED` и `CHECKED_IN` (Req 5.4, 5.9, 5.14). Если задача меняет логику availability — синхронизируйте с `availabilityForRoomType`.
- **Money discipline.** Все денежные расчёты — `Decimal(15,2)` с banker's rounding. UI рендеринг — через `formatKzt` с неразрывным пробелом (Req 8.9).
- **Property-Based Testing — обязательная гарантия.** Фаза 18 не должна откладываться: P1, P2, P3, P7 и P8 — критичные инварианты, без них есть риск молчаливого нарушения мультиарендности или финансовой целостности.
- **Ad-hoc charges не равны полноценному F&B.** В v1 нет меню/инвентаря/POS — только ad-hoc записи с категорией. Любая попытка добавить «настоящий» инвентарный модуль — отдельный спек и v2.
- **Out of Scope в v1.** Channel Manager, Kaspi Pay/QR API, фискализация ОФД, овербукинг, WAITLIST, группы броней, split bill, программа лояльности, корпоративные клиенты, public API. См. соответствующий раздел в `requirements.md`.
- **Открытые вопросы для решения по ходу.** Конкретный email-провайдер (Resend vs SES vs SMTP), хостинг workers (Render vs Fly.io vs ECS), Bot_Challenge провайдер (Cloudflare Turnstile по умолчанию), регион хранения PostgreSQL (РК vs ЕС), pg-boss vs BullMQ — фиксируем при реализации соответствующих фаз и обновляем `## Open Questions` в `design.md`.
