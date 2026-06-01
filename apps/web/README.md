# `@hotel-pms/web`

Next.js 14 App Router приложение Hotel PMS. Запускается из корня монорепо
через `corepack pnpm --filter @hotel-pms/web dev`.

## Tenant_Resolver (task 2.2)

Многоарендность v1 строится на двух слоях:

1. **Edge middleware — `src/middleware.ts`.**
   Парсит первый сегмент URL (`/{hotelSlug}/...`), отсекает зарезервированные
   префиксы (`api`, `_next`, `login`, `register-tenant`, `admin`, `book`,
   `invite`, статика) и валидирует формат slug по Req 1.5
   (`^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$`, длина 3..40). Если slug
   корректен по форме — кладёт его в заголовок `x-tenant-slug` запроса.
   Если первый сегмент не похож на slug или зарезервирован — middleware
   просто пропускает запрос, и Next.js обрабатывает его обычным образом.

   Middleware не делает запросов в Postgres: в Edge runtime нет
   `node:async_hooks` и нет TCP-доступа к БД, поэтому проверка
   существования Tenant вынесена на server-side.

2. **Server-side helper — `src/lib/tenant.ts` (`resolveTenant()`).**
   Читает `x-tenant-slug` через `headers()`, ищет `Tenant` в БД (это
   глобальная таблица, RLS на ней не действует — см. design.md §4.4) и
   возвращает безопасный набор полей. Если slug отсутствует или Tenant
   не найден — `notFound()`. Next.js рендерит ближайший `not-found.tsx`
   без какой-либо информации о соседних тенантах (Req 1.2).

   Helper обёрнут в React `cache(...)`, поэтому многократные вызовы из
   layout / page / вложенных RSC внутри одного запроса обращаются к
   Prisma ровно один раз.

### Как использовать в Server Action

`resolveTenant()` выдаёт `tenantId`, после чего доменные запросы должны
выполняться через `withTenant(tenant.id, async (tx) => ...)` из
`@hotel-pms/db`. Эта обёртка открывает Prisma-транзакцию, выполняет
`SET LOCAL ROLE app_user` и `SET LOCAL app.current_tenant_id`, и тогда
PostgreSQL RLS отфильтровывает чужие строки на чтение и не даёт писать
с чужим `tenantId` (Req 1.6, 1.9, 1.10).

```ts
"use server";
import { resolveTenant } from "@/lib/tenant";
import { withTenant } from "@hotel-pms/db";

export async function createReservation(input: CreateReservationInput) {
  const tenant = await resolveTenant();
  return withTenant(tenant.id, async (tx) => {
    // tx.reservation.create({ ... }) — RLS активен.
  });
}
```

### Acceptance task 2.2

Запрос на несуществующий slug возвращает 404 без раскрытия информации
о других тенантах. Smoke-проверка прошла на dev-сервере:

- `GET /acme-test` (зарегистрированный slug) → 200, рендерится карточка
  тенанта.
- `GET /no-such-slug-zzz` → 404, ответ не содержит названий или slug'ов
  существующих тенантов.
- `GET /` → 200 (заглушка домашней страницы).
- `GET /login` → 404 без утечки PII (зарезервированный префикс не идёт
  через Tenant_Resolver).

## Authentication (task 2.3)

NextAuth.js v5 (Auth.js) с Credentials-провайдером, JWT в httpOnly
cookie на 8 часов и bcrypt cost 12 (Req 2.1, 2.2, 2.3).

### Архитектура

- **`src/auth.ts`** — центральный конфиг Auth.js. Экспортирует `auth`,
  `handlers`, `signIn`, `signOut`. Сессия — JWT-only (`strategy: "jwt"`,
  `maxAge: 8 * 60 * 60`), без таблицы Session в БД.
- **`src/app/api/auth/[...nextauth]/route.ts`** — re-export `handlers.GET`
  и `handlers.POST`. Auth.js сам обрабатывает `/api/auth/csrf`,
  `/api/auth/callback/credentials`, `/api/auth/session`,
  `/api/auth/signout`.
- **`src/lib/passwords.ts`** — `hashPassword()` / `verifyPassword()`
  поверх `bcryptjs`, фактор стоимости 12. Используется при создании
  и активации учёток (фазы 2.8–2.9, 10.7).
- **`src/types/next-auth.d.ts`** — module augmentation `User`,
  `Session`, `JWT` доменными полями `role`, `tenantId`, `locale`,
  `theme`. Эти поля кладутся в JWT в callback `jwt` и читаются в
  Server Components / Server Actions через `await auth()`.

### Как войти

URL формы — `/login`. Поля:

- `email` — email длиной до 254 символов (Req 2.1).
- `password` — пароль 8..128 символов.
- `tenantSlug` — slug отеля. Сотрудники тенанта (HOTEL_OWNER,
  RECEPTIONIST, HOUSEKEEPER) обязаны его указать. SUPER_ADMIN
  логинится без slug — у него `tenantId IS NULL` в БД.

При любой неверной комбинации — единое локализованное сообщение
«Неверный email или пароль» (Req 2.12). Сообщение НЕ различает,
какое именно из полей было неверным.

### Как выйти

URL — `/logout`. Кнопка вызывает Server Action `logoutAction`
(`src/app/login/actions.ts`), который зовёт `signOut({ redirectTo: "/login" })`.
Auth.js чистит JWT cookie (`Set-Cookie: ...session-token=; Max-Age=0`).

### Cookie

- В dev (`http://localhost:3000`): `authjs.session-token`,
  `HttpOnly`, `SameSite=Lax`.
- В prod (через HTTPS): `__Secure-authjs.session-token`, `HttpOnly`,
  `Secure`, `SameSite=Lax`.

JWT и cookie живут 8 часов от последнего обновления (sliding
refresh — Req 2.9 будет включён на задаче 2.7 совместно с middleware
auth-gate).

### Как защищать маршруты

На фазе 2.3 нет middleware-уровневого auth-gate: все Server Actions
сами вызывают `await auth()` и проверяют роль через `requireRole()`
(приходит в задаче 2.6 — RBAC-декоратор). Tenant_Resolver middleware
оставлен в прежнем виде — slug parsing продолжает работать без
конфликтов с Auth.js.

### Smoke-test acceptance

Проверка task 2.3 «успешный вход создаёт сессию, выход её удаляет»
выполнена смоук-скриптом против Neon-БД и `next dev`:

1. Создаётся временный Tenant + User (HOTEL_OWNER) с bcrypt-хешем
   пароля.
2. `GET /api/auth/csrf` → читает `csrfToken`.
3. `POST /api/auth/callback/credentials` (email + password +
   tenantSlug + csrfToken) → status 302 + `Set-Cookie:
authjs.session-token=...; HttpOnly; SameSite=Lax`.
4. `GET /api/auth/session` с cookie → JSON
   `{ user: { email, id, role: "HOTEL_OWNER", tenantId, locale,
theme }, expires: <now + 8h> }`.
5. `POST /api/auth/signout` → status 302 + `Set-Cookie:
authjs.session-token=; Max-Age=0`.
6. `GET /api/auth/session` без cookie → `null`.

Скрипт удалён после прогона. Acceptance ✅.

### Required env vars

| Переменная        | Назначение                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SECRET`     | Ключ подписи JWT Auth.js. Минимум 32 байта. Для dev — генерируется через `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` или `pnpm dlx auth secret`. |
| `DATABASE_URL`    | Connection string на Postgres (Neon). Используется Prisma в `authorize()` колбэке для поиска User.                                                                                 |
| `AUTH_URL` (опц.) | Только для self-hosted без Vercel-заголовков. У нас `trustHost: true`, переменная не нужна для dev.                                                                                |

См. `apps/web/.env.example` для шаблона. Файл `.env.local` уже в
`.gitignore` — реальные секреты в репозиторий не попадают.

## Lockout (task 2.4)

Защита от подбора пароля (Req 2.13) реализована в
`src/lib/login-attempts.ts` и подключена в `authorize()`
(`src/auth.ts`).

### Правило

5 неуспешных попыток входа для одного email в скользящем окне 15 минут
блокируют дальнейшие попытки входа для этого email. Пока email
заблокирован, отклоняется **любая** попытка — включая попытку с верным
паролем (acceptance task 2.4: «6-я попытка отклоняется даже с верным
паролем»).

### Как это работает

- `isLockedOut(email)` считает строки `LoginAttempt` с `success = false`
  и `attemptedAt >= now() - 15 минут`; возвращает `true`, если их `>= 5`.
- `recordAttempt(email, success, ip)` пишет каждую попытку (успешную и
  неуспешную) в `LoginAttempt`. На lockout влияют только неуспешные.
- В `authorize()` проверка `isLockedOut` выполняется **до** сверки
  пароля, поэтому корректный пароль во время блокировки не проходит.
- Email нормализуется к нижнему регистру при подсчёте и записи —
  вариация регистра (`User@x.kz` / `user@x.kz`) не обходит лимит.

### Скользящее окно вместо `lockedUntil`

Подход sliding-window эквивалентен «5 неудач → блок на 15 минут»: после
5-й неудачи счётчик равен 5 и вход заблокирован; блокировка сохраняется,
пока неудачные попытки не «состарятся» (т.е. пока с момента последней
неудачи не пройдёт 15 минут). Отдельное поле `lockedUntil` не требуется.

### Сообщение об ошибке

Наружу остаётся единое «Неверный email или пароль» (Req 2.12). Причина
«слишком много попыток» **не** раскрывается сознательно — чтобы не
давать атакующему дополнительный сигнал и не плодить варианты сообщений
вопреки Req 2.12.

### Таблица

`LoginAttempt` — глобальная инфраструктурная таблица (RLS не включён,
см. design.md §4.4), поэтому учёт идёт через глобальный `prisma`
(роль BYPASSRLS) без `withTenant`.

### Smoke-test acceptance

Проверка task 2.4 выполнена смоук-скриптом против Neon-БД (удалён после
прогона). Сценарии:

1. 4 неудачи за окно → `isLockedOut` = false.
2. 5-я неудача → `isLockedOut` = true.
3. 6-я попытка с верным паролем отклоняется (email заблокирован). ✅
4. Вариация регистра email тоже заблокирована (нормализация).
5. Другой email не затронут.
6. 10 успешных попыток не блокируют (учёт только `success = false`).
7. 6 неудач 16 минут назад не блокируют (вне окна).

Acceptance ✅.
