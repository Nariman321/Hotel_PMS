# Hotel PMS

Многоарендная (multi-tenant) SaaS Property Management System для отелей. Целевой рынок v1 — Республика Казахстан, продукт позиционируется как локальная альтернатива Servio, Exely и Opera PMS.

Ключевые возможности первой версии:

- Изолированные рабочие пространства тенантов под URL `app.domain.com/{hotelSlug}`.
- Шахматка броней (Booking_Grid) — Gantt-календарь с drag-and-drop.
- Управление номерным фондом, тарифами, гостями, бронированиями, заселением и выселением.
- Folio: начисления, оплаты (`CASH`, `CARD`, `BANK_TRANSFER`, `KASPI`), частичные сторно.
- Booking_Engine: публичные прямые бронирования с подтверждением по email.
- Onboarding_Wizard для первоначальной настройки отеля.
- Отчёты: Occupancy, ADR, RevPAR, дневная выручка, журнал смены, экспорт CSV/XLSX.
- Многоязычный интерфейс: русский, казахский, английский. Валюта — KZT.

## Стек

Next.js 14 (App Router) + TypeScript, PostgreSQL 15+ с RLS и `EXCLUDE USING gist`, Prisma, NextAuth.js v5, pg-boss для фоновых задач, Tailwind CSS + shadcn/ui, next-intl, Resend/SMTP для писем, Cloudflare Turnstile.

## Структура монорепо

```
apps/
  web/        — Next.js App Router (PMS UI и Booking_Engine)
  workers/    — Node-процесс с фоновыми задачами на pg-boss
packages/
  db/         — Prisma schema, миграции, низкоуровневые helpers
  shared/     — общие типы, zod-схемы, утилиты для денег и дат
  embed/      — esbuild-сборка JS-виджета Booking_Engine
```

## Локальный запуск

Требования: Node.js >= 20 (см. `.nvmrc`), pnpm 9 (`corepack enable`).

```bash
pnpm install
pnpm dev
```

Полезные скрипты:

- `pnpm build` — сборка всех пакетов через Turborepo.
- `pnpm lint` — линтер во всех пакетах.
- `pnpm typecheck` — TypeScript проверка типов.
- `pnpm test` — прогон тестов.

## Документация

- **Полный разбор проекта для команды:** [`docs/PROJECT_OVERVIEW.md`](./docs/PROJECT_OVERVIEW.md) — зачем нужен, технологии, статус, что дальше.
- **Гайд для разработчиков:** [`CONTRIBUTING.md`](./CONTRIBUTING.md) — настройка, команды, git-флоу.
- **Стандарты кода:** [`CODING_STANDARDS.md`](./CODING_STANDARDS.md).
- **Эксплуатация:** [`docs/ops/runbook.md`](./docs/ops/runbook.md), [`docs/ops/disaster-recovery.md`](./docs/ops/disaster-recovery.md).

Полная спецификация продукта — в `.kiro/specs/hotel-pms/`:

- `requirements.md` — функциональные и нефункциональные требования (EARS).
- `design.md` — техническая архитектура и схема данных.
- `tasks.md` — план реализации (191 задача; `[x]` готово / `[ ]` в работе).

> `.kiro/specs/` — канонический источник, `docs/specs/` — его байт-в-байт зеркало для инструментов вне Kiro. При правке спеки обновляются обе копии.

## Статус

≈83% (159/191 задач). Критический путь продукта (номера → тарифы → брони → шахматка → check-in/out → Folio → Booking_Engine) готов и покрыт тестами. Оставшиеся задачи требуют живой инфраструктуры/кредов (тестовая БД для PBT/E2E, Sentry, S3-бэкапы, деплой). Подробности — в [`docs/PROJECT_OVERVIEW.md`](./docs/PROJECT_OVERVIEW.md) §5–6.
