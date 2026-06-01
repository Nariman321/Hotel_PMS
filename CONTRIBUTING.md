# Contributing — Hotel PMS

Гайд для команды: настройка окружения, команды, git-флоу, договорённости.
Полный разбор проекта — [`docs/PROJECT_OVERVIEW.md`](./docs/PROJECT_OVERVIEW.md).
Стандарты кода — [`CODING_STANDARDS.md`](./CODING_STANDARDS.md).

---

## 1. Требования к окружению

- **Node.js ≥ 20** (см. `.nvmrc` — 20.18.0). Рекомендуется `nvm`/`fnm`.
- **pnpm 9** через corepack: `corepack enable`.
- **PostgreSQL 15+** с расширением `btree_gist` (для EXCLUDE-констрейнтов).
  Локально — Docker или managed dev-инстанс (Neon/Supabase).

> На Windows pnpm может быть не в PATH — тогда вызывайте `corepack pnpm ...`.

---

## 2. Первый запуск

```bash
# 1. Установить зависимости всех воркспейсов
pnpm install

# 2. Завести локальные env-файлы из примеров (НЕ коммитить!)
copy .env.example .env                      # Windows
copy apps\web\.env.example apps\web\.env.local
#  cp .env.example .env                     # macOS/Linux
#  cp apps/web/.env.example apps/web/.env.local

# 3. Прописать DATABASE_URL (своя dev-БД) и AUTH_SECRET:
#    node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# 4. Применить миграции и засеять данными
pnpm --filter @hotel-pms/db prisma migrate deploy
pnpm --filter @hotel-pms/db seed

# 5. Запустить dev-сервер
pnpm --filter web dev          # http://localhost:3000
pnpm --filter workers dev      # (опционально) фоновые задачи
```

Тестовый вход после seed: `owner@grand-hotel.kz` / `ChangeMe123!`,
отель — slug `grand-hotel`.

---

## 3. Основные команды

| Команда                                          | Что делает                      |
| ------------------------------------------------ | ------------------------------- |
| `pnpm --filter web dev`                          | Dev-сервер Next.js              |
| `pnpm --filter workers dev`                      | Воркеры pg-boss (watch)         |
| `pnpm build`                                     | Сборка всех пакетов (Turborepo) |
| `pnpm typecheck`                                 | Проверка типов во всех пакетах  |
| `pnpm lint`                                      | ESLint во всех пакетах          |
| `pnpm test`                                      | Тесты во всех пакетах           |
| `pnpm --filter web test -- --run <pattern>`      | Точечный прогон тестов web      |
| `pnpm --filter @hotel-pms/db prisma studio`      | Просмотр БД                     |
| `pnpm --filter @hotel-pms/db prisma migrate dev` | Создать миграцию (локально)     |
| `pnpm format` / `pnpm format:check`              | Prettier write / check          |

**Перед коммитом обязательно:** `pnpm lint && pnpm typecheck && pnpm test`.

---

## 4. Git-флоу

- **Не пушим напрямую в `main`.** Работаем через ветки и PR.
- Ветки: `feature/<краткое-описание>`, `fix/<issue>`, `chore/...`.
- **Conventional commits:** `feat:`, `fix:`, `refactor:`, `docs:`,
  `chore:`, `test:`. Пример: `feat(folio): partial payment reversal`.
- **Маленькие PR** (< 400 строк), одна задача — один PR.
- В описании PR: что сделано, что протестировано, ссылка на задачу из
  `tasks.md` (например, «closes 9.7»).
- CI (`.github/workflows/ci.yml`) гоняет: prisma validate → format →
  typecheck → lint → build → тесты. Зелёный CI обязателен для merge.

---

## 5. Работа над задачами

1. Открой `.kiro/specs/hotel-pms/tasks.md`, найди первую `- [ ]` по
   порядку (или согласованную с командой).
2. Прочитай её `_Requirements:` и соответствующие разделы
   `requirements.md` и `design.md`.
3. Реализуй **только эту задачу**.
4. Прогони typecheck/lint/test. Убедись, что критерии `Acceptance:`
   выполнены.
5. Поставь `[x]` в **обеих** копиях: `.kiro/specs/...` и `docs/specs/...`
   (они держатся байт-в-байт синхронными).
6. Открой PR.

---

## 6. Договорённости по коду (кратко)

- **TypeScript strict, без `any`** без обоснующего комментария.
- **Деньги — только `Decimal(15,2)` KZT**, через `formatKzt`/`parseKzt`
  из `@hotel-pms/shared`. Никаких float.
- **Время хранится в UTC**, отображается в таймзоне тенанта.
- **Каждый тенант-скоупный запрос идёт через `withTenant`** (RLS). Не
  обходить RLS напрямую.
- **Изменения схемы — только через миграции Prisma.** Никаких
  `prisma db push` на общих окружениях.
- **Мутации — Server Actions**, чтения — Server Components. `"use client"`
  только когда нужны state/effects.
- **Idempotency-Key** на мутирующих эндпоинтах.
- Полный свод — `CODING_STANDARDS.md`.

---

## 7. Безопасность и секреты

- **Секреты — только в env-хранилище**, никогда в git. `.env`,
  `.env.local`, `packages/db/.env` уже в `.gitignore`.
- Не логировать PII (email маскируется в аудите).
- Не пушить ветку с реальными ключами. Если секрет попал в историю —
  ротировать (см. `docs/ops/runbook.md` §4).

---

## 8. Полезные документы

- Архитектура и модель данных: `.kiro/specs/hotel-pms/design.md`
- Требования: `.kiro/specs/hotel-pms/requirements.md`
- План: `.kiro/specs/hotel-pms/tasks.md`
- Эксплуатация: `docs/ops/runbook.md`, `docs/ops/disaster-recovery.md`
- Разбор проекта: `docs/PROJECT_OVERVIEW.md`
