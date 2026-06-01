# Hotel PMS — полный разбор проекта

> Документ для новых членов команды. Объясняет зачем нужен проект, как он
> устроен, какие технологии использованы, на чём мы остановились и что
> делать дальше. Читать вместе со спецификацией в `.kiro/specs/hotel-pms/`.

Дата актуализации: 2026-06-01.

---

## 1. Зачем нужен проект

**Hotel PMS** — многоарендная (multi-tenant) SaaS Property Management
System: система управления отелем, которую отели покупают по подписке.

**Проблема.** Отелям в Казахстане нужна система для управления номерами,
бронированиями, заселением/выселением, счетами гостей и прямыми
продажами. Существующие решения (Servio, Exely, Opera PMS) — либо дорогие
и тяжёлые, либо плохо локализованы под рынок РК (язык, валюта KZT,
налоговые/фискальные реалии, способы оплаты вроде Kaspi).

**Решение.** Локальная SaaS-альтернатива: каждый отель получает
изолированное рабочее пространство (тенант) под URL
`app.domain.com/{hotelSlug}` с поддержкой:

- **Шахматки броней** (Booking_Grid) — Gantt-календарь: строки = номера,
  колонки = даты, блоки = брони со статусами. Центральный экран продукта.
- Управления номерным фондом, типами номеров, тарифами, гостями.
- Цикла брони: создание → заселение (check-in) → выселение (check-out),
  walk-in за один клик, отмена, no-show.
- **Folio** (счёт гостя): начисления, оплаты (`CASH`, `CARD`,
  `BANK_TRANSFER`, `KASPI`), частичные сторно, реоткрытие счёта.
- **Booking_Engine** — публичные прямые бронирования: hosted-страница и
  встраиваемый JS-виджет для сайта отеля, с подтверждением по email.
- **Onboarding_Wizard** — мастер первичной настройки отеля.
- Отчётов: Occupancy, ADR, RevPAR, дневная выручка, журнал смены, экспорт
  CSV/XLSX.
- Многоязычного интерфейса: русский, казахский, английский. Валюта — KZT,
  часовой пояс по умолчанию — Asia/Almaty.

**Целевой рынок v1** — Республика Казахстан.

### Что НЕ входит в v1 (важно для ожиданий команды)

Явно отложено (подробности — `requirements.md` → «Out of Scope»):
Channel Manager / синхронизация с OTA, встроенная фискализация (ОФД/ККМ),
прямая интеграция Kaspi Pay API, овербукинг, waitlist, групповые брони,
single-folio на несколько броней, полноценный F&B/склад, программа
лояльности, корпоративные договоры. Эти сценарии в v1 делаются вручную
через стойку.

---

## 2. Технологии и почему именно они

| Слой              | Технология                           | Зачем                                                                                        |
| ----------------- | ------------------------------------ | -------------------------------------------------------------------------------------------- |
| Фреймворк         | **Next.js 14 (App Router)**          | Server Components для чтений, Server Actions для мутаций, единый деплой UI+API               |
| Язык              | **TypeScript (strict)**              | Безопасность типов; `any` запрещён без обоснования                                           |
| БД                | **PostgreSQL 15+**                   | RLS (изоляция тенантов), `EXCLUDE USING gist` (запрет пересечения броней), партиционирование |
| ORM               | **Prisma**                           | Типобезопасные запросы, миграции; client extension навешивает tenant-контекст                |
| Изоляция тенантов | **Row-Level Security (RLS)**         | Защита от cross-tenant утечек на уровне БД, а не только приложения                           |
| Auth              | **NextAuth.js v5 (Auth.js)**         | Сессии, credentials-провайдер, блокировка после неудачных входов                             |
| Фоновые задачи    | **pg-boss**                          | Очереди поверх той же PostgreSQL: письма, экспирация броней, бэкапы, анонимизация            |
| UI                | **Tailwind CSS + shadcn/ui (Radix)** | Доступные примитивы (WCAG 2.1 AA), быстрая вёрстка                                           |
| i18n              | **next-intl**                        | ru/kk/en, App Router-native                                                                  |
| Email             | **Resend / SMTP (nodemailer)**       | Транзакционные письма; в dev — TestMode (не уходят)                                          |
| Анти-бот          | **Cloudflare Turnstile**             | Защита публичного Booking_Engine (env-gated)                                                 |
| Деньги            | **decimal.js**                       | `Decimal(15,2)` KZT, банковское округление (HALF_EVEN) — никаких float                       |
| Монорепо          | **pnpm + Turborepo**                 | Общие пакеты, кэш сборок                                                                     |
| Тесты             | **Vitest + fast-check**              | Юнит-тесты + property-based тесты инвариантов                                                |
| Сборка воркеров   | **tsup**                             | Бандлинг TS-исходников в `dist/index.js`                                                     |
| Виджет            | **esbuild**                          | Лёгкий бандл встраиваемого Booking_Engine виджета                                            |

**Ключевые архитектурные решения:**

- **Single shared DB, single schema, `tenant_id` на каждой доменной
  таблице** + RLS. Дёшево в эксплуатации, масштабируется до тысяч
  тенантов, но требует строгой защиты — поэтому RLS обязательна.
- **Все мутации идут через Prisma-расширение `withTenant`**, которое
  выставляет `app.current_tenant_id`. Прямой обход RLS запрещён.
- **Деньги — только `Decimal(15,2)` KZT**, через `formatKzt`/`parseKzt`.
- **Время хранится в UTC**, отображается в таймзоне тенанта.
- **Idempotency-Key** на мутирующих эндпоинтах.
- **Transactional outbox** для писем: письмо ставится в очередь в той же
  транзакции, что и бизнес-операция (нет «фантомных» писем).

---

## 3. Структура монорепо

```
apps/
  web/        — Next.js App Router: PMS UI + Booking_Engine + админка
  workers/    — Node-процесс с фоновыми задачами на pg-boss
packages/
  db/         — Prisma schema, миграции, helpers (withTenant, audit, outbox)
  shared/     — общие типы, zod-схемы, money.ts, date.ts, pii.ts
  embed/      — esbuild-сборка JS-виджета Booking_Engine
docs/
  ops/        — disaster-recovery.md, runbook.md
  specs/      — зеркало спецификации (для инструментов вне .kiro)
.kiro/specs/hotel-pms/  — КАНОНИЧЕСКАЯ спецификация (requirements/design/tasks)
```

### Как устроен `apps/web`

- `src/app/[hotelSlug]/` — тенант-скоупные экраны: grid (шахматка),
  reservations, rooms, rates, guests, housekeeping, reports, settings,
  onboarding.
- `src/app/(public)/book/` — публичный Booking_Engine (без авторизации).
- `src/app/admin/` — панель SUPER_ADMIN: subscriptions, tenants, backups.
- `src/app/api/` — роуты: `grid` (long-polling шахматки), `vitals`,
  `auth`.
- `src/lib/` — `tenant.ts` (resolveTenant), `require-role.ts`/`rbac.ts`
  (авторизация), `idempotency.ts`, `rate-limit.ts`, `turnstile.ts`,
  `observability.ts` (p95-инструментация), `audit*`.

### Как устроен `apps/workers`

- `src/index.ts` — bootstrap pg-boss + health-endpoint + graceful shutdown.
- `src/handlers/` — обработчики очередей: `emailSend`, `provisionalExpire`,
  `piiAnonymize`, `idempotencyCleanup`, `auditArchive`, `backupVerify`,
  `backupAlert`.
- `src/email/` — провайдер (Resend/SMTP/Test), retry-политика, шаблоны.

---

## 4. Доменные инварианты (что система гарантирует)

Эти правила — суть продукта, они закреплены в БД и проверяются тестами:

1. **Изоляция тенантов** — ни один запрос не видит чужие данные (RLS).
2. **Нет пересечений броней** — на один номер не бывает двух активных
   броней (`BOOKED|CHECKED_IN|PROVISIONAL`) на пересекающиеся даты
   (`EXCLUDE USING gist`).
3. **Баланс Folio** — `outstanding = Σначислений − Σсторно начислений −
Σоплат + Σсторно оплат`, с точностью 0.01 KZT.
4. **Неотрицательный финальный баланс** — закрытый Folio имеет
   outstanding = 0; переплата отклоняется.
5. **Детерминизм цены** — одинаковые входы дают одинаковую стоимость;
   tie-breaker по rate-plan строго определён.
6. **Денежное округление** — банковское (HALF_EVEN), round-trip
   `parse(format(x)) === x`.
7. **Append-only AuditLog** — UPDATE/DELETE запрещены триггером.
8. **Soft-delete** — Room/RoomType не удаляются физически, исторические
   ссылки разрешимы.
9. **PROVISIONAL TTL** — неподтверждённые брони движка живут 30 минут,
   потом воркер их отменяет.

Подробнее — `design.md` (раздел Property-Based Testing) и `tasks.md`
(фаза 18).

---

## 5. На чём мы остановились (статус на 2026-06-01)

**Прогресс: 159 / 191 задач (≈83%).** План и галочки — в
`.kiro/specs/hotel-pms/tasks.md` (канон) и его зеркале
`docs/specs/hotel-pms/tasks.md`.

### Полностью готово (и покрыто тестами/сборкой)

- **Фундамент:** монорепо, Next.js, воркеры, Prisma, CI, Husky.
- **БД:** модели, RLS, EXCLUDE-констрейнты, partial-индексы,
  immutability аудита, партиционирование, перф-индексы, seed.
- **Мультиарендность и Auth:** `withTenant`, Tenant_Resolver, NextAuth,
  блокировка входа, RBAC `requireRole`, регистрация тенанта.
- **Критический путь продукта (целиком):** номера → типы → тарифы →
  брони → шахматка → check-in/out → Folio → Booking_Engine.
- **Onboarding_Wizard**, **Email_Service** (outbox + воркер + шаблоны),
  **Reports_Service** (+ CSV/XLSX), **UI/design-система** (shadcn, темы,
  i18n, web-vitals), **Audit log** (+ UI).
- **Фоновые воркеры:** provisional-expire, pii-anonymize,
  idempotency-cleanup, audit-archive, backup-verify, **backup-alert**.
- **PII и lifecycle:** экспорт/анонимизация гостя, soft-delete, запрет
  физического DELETE.
- **Наблюдаемость:** p95-инструментация критичных Server Actions
  (`observability.ts`).
- **Бэкапы (код+UI+док):** воркер verify, уведомление SUPER_ADMIN об
  ошибке + авто-повтор, UI `/admin/backups`, Disaster Recovery документ.
- **Деплой (артефакты):** Dockerfile для web и workers, `.dockerignore`,
  сводный `.env.example`, CI с тестами, deploy-workflow (migrate→deploy),
  Runbook.
- **Property-Based Tests (без БД):** Money Rounding (P12), Pricing
  Determinism (P11).

### Числа тестов

web — 1055, workers — 60, shared — 63. Все зелёные. Сборка web (30
маршрутов) и workers проходит.

---

## 6. Что делать дальше (оставшиеся 32 задачи)

Всё оставшееся требует **живой инфраструктуры или внешних кредов** —
поэтому отложено до подключения командой. Сгруппировано по блокерам:

### Блокер: нужна тестовая БД с rollback между тестами

- **18.1** — фикстура тестовой БД (transaction rollback).
- **18.2–18.11** — property-based тесты, требующие БД: Tenant Isolation,
  No-Overlap, Folio Balance/Non-Negative, Booking_Source, PROVISIONAL
  TTL, Audit-or-Rollback, Email Outbox-or-Rollback, Anonymization,
  Soft-Delete Invisibility.
- **18.14** — PBT Reservation_Status Legality (нужна формализация
  state-machine; см. примечание ниже).
- **19.1–19.9** — E2E через Playwright (login, бронь на стойке, walk-in,
  booking-engine flow, реоткрытие Folio, онбординг, инвайт, RLS-интеграция,
  a11y-снапшоты axe-core).

### Блокер: внешние сервисы / аккаунты

- **16.1** — включить managed PITR (≥7 дней) на проде.
- **16.2 / 16.3** — ежедневный logical dump в S3 + AES-256 ключи в KMS.
- **17.1** — подключить Sentry/OpenTelemetry (нужен DSN).
- **17.3** — алёрт SUPER_ADMIN при устойчивом превышении p95 (поверх
  готового `LatencyAggregator`).
- **17.4** — нагрузочный тест k6/artillery (50 RPS/тенант, 1000 тенантов).
- **17.5** — Web Vitals dashboard в проде.

### Блокер: деплой и домены

- **20.6** — деплой web (Vercel/Render) + workers (Render/Fly.io).
- **20.7** — поднять managed PostgreSQL с PITR, роль с RLS.
- **20.8** — настроить домены `app.{root}` и `book.{root}` + SSL.
- **20.9** — smoke-тесты после деплоя.

> **Примечание по 18.14.** State-machine статусов брони сейчас размазана
> по Server Actions, а не вынесена в отдельный чистый модуль. Перед PBT
> стоит сначала выделить её в `packages/shared` или
> `reservations/state-machine.ts` — это рефакторинг, который нужно
> согласовать, чтобы правила не разошлись с реальным кодом.

### Рекомендуемый порядок для команды

1. Поднять managed PostgreSQL для dev/staging (20.7) — разблокирует 18.x и 19.x.
2. Настроить Playwright-харнесс (19.1) и фикстуру БД (18.1).
3. Реализовать PBT/E2E инварианты (18.2–18.11, 19.x).
4. Параллельно: Sentry (17.1) + алёрты (17.3).
5. Бэкап-инфраструктура (16.1–16.3) и деплой (20.6–20.9).

---

## 7. Источники правды (читать каждую сессию)

| Документ          | Путь                                    | Назначение                               |
| ----------------- | --------------------------------------- | ---------------------------------------- |
| Инструкции для AI | `AGENTS.md`                             | Как ассистенты работают над проектом     |
| Стандарты кода    | `CODING_STANDARDS.md`                   | React/TS/Next.js, безопасность, тесты    |
| Требования        | `.kiro/specs/hotel-pms/requirements.md` | 23 функц. + нефункц. требования (EARS)   |
| Дизайн            | `.kiro/specs/hotel-pms/design.md`       | Архитектура, модель данных, RLS, индексы |
| План задач        | `.kiro/specs/hotel-pms/tasks.md`        | 191 задача, 21 фаза, `[x]`/`[ ]`         |
| DR-план           | `docs/ops/disaster-recovery.md`         | RTO ≤4ч                                  |
| Runbook           | `docs/ops/runbook.md`                   | Инциденты, restore, ротация секретов     |

> `.kiro/specs/` — канон. `docs/specs/` — байт-в-байт зеркало для
> инструментов, не читающих `.kiro/`. При правке спеки обновляй обе копии.

---

## 8. Быстрый старт для разработчика

См. `CONTRIBUTING.md` — настройка окружения, команды, git-флоу,
conventional commits.

```bash
corepack enable          # включить pnpm
pnpm install
pnpm --filter web dev     # dev-сервер Next.js
```

> На этой машине pnpm запускается как `corepack pnpm` (нет в PATH).
