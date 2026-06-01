/**
 * Hotel PMS — Tenant_Resolver + Auth guard middleware (tasks 2.2, 2.7).
 *
 * Объединяет две edge-runtime обязанности:
 *
 *   1. Tenant_Resolver (task 2.2, Req 1.1/1.2). Парсит `hotelSlug` из
 *      первого сегмента URL и пробрасывает его в заголовок
 *      `x-tenant-slug`. Существование Tenant в БД проверяет уже
 *      Node-runtime helper `resolveTenant()` (`./lib/tenant.ts`),
 *      потому что Edge runtime не имеет TCP-доступа к Postgres и
 *      `node:async_hooks`.
 *
 *   2. Auth guard + sliding refresh (task 2.7, Req 2.9/2.10). Оборачиваем
 *      middleware в Auth.js v5 `auth(...)` поверх EDGE-SAFE `authConfig`
 *      (`./auth.config.ts`) — без Credentials/bcrypt/Prisma. Благодаря
 *      этому:
 *        - `req.auth` несёт текущую сессию (или `null`, если JWT истёк);
 *        - на КАЖДОМ проходе через middleware Auth.js перечитывает JWT и,
 *          если он старше `session.updateAge` (15 мин), ПЕРЕ-ВЫДаёт его с
 *          новым `exp = now + maxAge` и прикрепляет обновлённую cookie к
 *          ответу. Это и есть sliding refresh: активность сдвигает
 *          8-часовое окно, простой > 8 часов даёт `req.auth === null`
 *          (Req 2.3, 2.10).
 *
 * Поведение guard'а:
 *   - Публичные маршруты (`/`, `/login`, `/logout`, `/register-tenant`,
 *     `/book/*`, `/invite/*`, `/api/*`, статика) пропускаются без
 *     проверки сессии.
 *   - Защищённые маршруты (`/admin/*` и любые tenant-маршруты
 *     `/{hotelSlug}/*`) при отсутствии сессии редиректят на
 *     `/login?returnTo=<исходный URL>` (Req 2.9). `returnTo` проходит
 *     через `sanitizeReturnTo` (anti open-redirect, Req 2.10) ещё до
 *     записи в query, хотя для внутреннего pathname он всегда валиден.
 *
 * Спуфинг заголовка: входящий `x-tenant-slug` всегда удаляется и
 * перезаписывается строкой из URL (либо не выставляется вовсе).
 *
 * См. design.md §4.2 «Tenant_Resolver», §15.1 и Req 1.1, 1.2, 2.9, 2.10.
 */

import NextAuth from "next-auth";
import { NextResponse, type NextRequest } from "next/server";

import { authConfig } from "@/auth.config";
import { sanitizeReturnTo } from "@/lib/return-to";

/**
 * Edge-safe экземпляр Auth.js ТОЛЬКО для middleware: поднимается из
 * `authConfig` без провайдеров (Credentials с bcrypt/Prisma живёт в
 * Node-runtime `@/auth`). Нужен лишь `auth` — обёртка middleware.
 */
const { auth } = NextAuth(authConfig);

/**
 * Имя заголовка, через который middleware пробрасывает slug в
 * Server Components / Server Actions. Должно совпадать с именем,
 * которое читает `resolveTenant()` (apps/web/src/lib/tenant.ts).
 */
const TENANT_SLUG_HEADER = "x-tenant-slug";

/**
 * Публичные top-level пути — НЕ требуют сессии и НЕ являются slug'ами.
 *   - `login` / `logout` / `register-tenant` — экраны аутентификации;
 *   - `book` — публичный Booking_Engine (гость без сессии, Req 17.5);
 *   - `invite` — активация приглашения сотрудника по токену (Req 19.16);
 *   - `api` — route handlers (в т.ч. `/api/auth/*` самого Auth.js),
 *     каждый из которых сам отвечает за свою авторизацию;
 *   - остальное — служебные ассеты Next.js (часть отсечена `matcher`).
 */
const PUBLIC_PREFIXES: ReadonlySet<string> = new Set([
  "_next",
  "api",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
  "login",
  "logout",
  "register-tenant",
  "book",
  "invite",
  "static",
  "assets",
]);

/**
 * Защищённый top-level путь панели SUPER_ADMIN. Требует сессии на уровне
 * middleware; конкретная роль проверяется в Server Actions/RSC через
 * `requireRole("SUPER_ADMIN")` (Req 2.5). Не является slug'ом, поэтому
 * заголовок `x-tenant-slug` для него не выставляется.
 */
const ADMIN_PREFIX = "admin";

/**
 * Hotel_Slug формат из Req 1.5: только `a-z`, `0-9`, `-`; длина 3..40;
 * без ведущего/завершающего `-`.
 */
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;
const MIN_SLUG_LENGTH = 3;
const MAX_SLUG_LENGTH = 40;

/** Совпадает ли первый сегмент с форматом Hotel_Slug (Req 1.5). */
function isSlugCandidate(candidate: string): boolean {
  return (
    candidate.length >= MIN_SLUG_LENGTH &&
    candidate.length <= MAX_SLUG_LENGTH &&
    SLUG_REGEX.test(candidate)
  );
}

/**
 * Строит редирект на `/login`, сохраняя исходный URL в `returnTo`
 * (Req 2.9, 2.10). `returnTo` — `pathname + search` запрошенного
 * защищённого маршрута; пропускаем через `sanitizeReturnTo` как
 * defense-in-depth перед записью в query.
 */
function redirectToLogin(request: NextRequest): NextResponse {
  const target = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  loginUrl.searchParams.set("returnTo", sanitizeReturnTo(target));
  return NextResponse.redirect(loginUrl);
}

/**
 * Основной middleware, обёрнутый в Auth.js `auth(...)`. Колбэк получает
 * `request` с дополнительным полем `request.auth: Session | null`.
 */
export default auth((request): NextResponse => {
  const { pathname } = request.nextUrl;
  const segments = pathname.split("/").filter(Boolean);

  // Сессия есть, если Auth.js сумел декодировать непросроченный JWT.
  const isAuthenticated = request.auth?.user != null;

  // Всегда очищаем входящий заголовок: клиент не должен подсунуть slug.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete(TENANT_SLUG_HEADER);

  const passThrough = (): NextResponse =>
    NextResponse.next({ request: { headers: requestHeaders } });

  // Корень `/` — публичный лендинг, без slug и без guard'а.
  if (segments.length === 0) {
    return passThrough();
  }

  const candidate = segments[0]!;

  // Публичные top-level пути — пропускаем без проверки сессии и slug-резолва.
  if (PUBLIC_PREFIXES.has(candidate)) {
    return passThrough();
  }

  // `/admin/*` — защищён, но это не tenant-маршрут (без x-tenant-slug).
  if (candidate === ADMIN_PREFIX) {
    if (!isAuthenticated) {
      return redirectToLogin(request);
    }
    return passThrough();
  }

  // Не похоже на slug → не tenant-маршрут. Не выставляем заголовок и не
  // навязываем guard: пусть Next.js отдаёт обычный 404.
  if (!isSlugCandidate(candidate)) {
    return passThrough();
  }

  // Публичные tenant-scoped подпути `/{hotelSlug}/invite/*` — активация
  // приглашения сотрудника по токену (Req 19.16, 19.17). Доступны без
  // сессии, но slug нужен `resolveTenant()`, поэтому заголовок ставим.
  if (segments[1] === "invite") {
    requestHeaders.set(TENANT_SLUG_HEADER, candidate);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // Tenant-маршрут `/{hotelSlug}/*` — защищён (Req 2.9). Без сессии —
  // редирект на /login с сохранением returnTo (Req 2.10).
  if (!isAuthenticated) {
    return redirectToLogin(request);
  }

  // Аутентифицирован: пробрасываем slug в Server Components.
  // Существование тенанта проверит `resolveTenant()` уже в Node runtime.
  requestHeaders.set(TENANT_SLUG_HEADER, candidate);
  return NextResponse.next({ request: { headers: requestHeaders } });
});

/**
 * `matcher` отсекает Next.js internals, статические файлы и любые пути с
 * расширением. Всё остальное проходит через middleware, где мы сами
 * различаем публичные, admin- и tenant-маршруты.
 */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
