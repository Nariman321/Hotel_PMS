/**
 * Hotel PMS — central NextAuth.js v5 (Auth.js) configuration (task 2.3).
 *
 * Конфигурирует Credentials-провайдера с email + password + опциональным
 * `tenantSlug`, JWT-сессией на 8 часов в httpOnly cookie и единым
 * локализованным сообщением об ошибке логина (Req 2.1, 2.2, 2.3, 2.12).
 *
 * Lockout (Req 2.13, task 2.4). До любой работы с паролем `authorize`
 * вызывает `isLockedOut(email)`; если email заблокирован (≥5 неуспешных
 * попыток за 15 минут) — немедленно возвращаем `null`. Это значит, что
 * даже верный пароль во время блокировки отклоняется (acceptance task 2.4).
 * Каждая попытка после сверки пароля фиксируется через `recordAttempt`.
 * Само сообщение наружу остаётся единым «Неверный email или пароль»
 * (Req 2.12) — отдельную причину «too many attempts» сознательно НЕ
 * раскрываем, чтобы не давать сигнал атакующему и не плодить варианты
 * сообщений вопреки Req 2.12.
 *
 * ВАЖНО про tenant.
 *   - SUPER_ADMIN логинится без `tenantSlug` (его учётка имеет
 *     `tenantId IS NULL`, см. design.md §4.4 и schema.prisma).
 *   - Сотрудники тенанта (HOTEL_OWNER / RECEPTIONIST / HOUSEKEEPER)
 *     обязаны передать корректный `tenantSlug` — внутри одного email-а
 *     может существовать несколько учёток в разных тенантах
 *     (`@@unique([email, tenantId])`).
 *   - Если `tenantSlug` передан, но тенант не найден или у пользователя
 *     иной `tenantId` — возвращаем `null` (Auth.js трактует это как
 *     fail). Никаких различимых ошибок наружу: единое сообщение
 *     «Неверный email или пароль» строится в UI (Req 2.12).
 *
 * Cookie. Auth.js v5 по умолчанию ставит JWT в httpOnly cookie
 *   - в dev: `authjs.session-token` (без Secure, потому что http://localhost);
 *   - в prod: `__Secure-authjs.session-token` (httpOnly + Secure + SameSite=Lax).
 * `maxAge: 8 * 60 * 60` устанавливает срок действия cookie И срок жизни
 * JWT (Req 2.3). Sliding refresh обеспечивается `session.updateAge`
 * (15 минут), заданным в edge-safe `authConfig` (см. `auth.config.ts`):
 * пока пользователь активен хотя бы раз в 8 часов, Auth.js пере-выдаёт
 * JWT с новым `exp = now + maxAge`, сдвигая окно (Req 2.10). При простое
 * дольше `maxAge` токен истекает, и middleware редиректит на `/login`
 * (Req 2.9).
 *
 * Split config (task 2.7). Session/JWT/pages/callbacks вынесены в
 * edge-safe `auth.config.ts`, чтобы middleware мог декодировать JWT в
 * Edge runtime без `bcryptjs`/`prisma`. Здесь, в Node-runtime модуле,
 * мы лишь добавляем Credentials-провайдер поверх базового конфига.
 */

import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";

import { prisma, type Role, type Locale, type Theme } from "@hotel-pms/db";

import { authConfig } from "@/auth.config";
import { isLockedOut, recordAttempt } from "@/lib/login-attempts";

/**
 * Извлекает IP клиента из заголовков запроса, который Auth.js передаёт
 * вторым аргументом в `authorize(credentials, request)`.
 *
 * Берём первый hop из `x-forwarded-for` (формат `client, proxy1, proxy2`),
 * иначе `x-real-ip`. Если ничего нет (например, в unit-тесте) → `null`.
 * Значение пишется в `LoginAttempt.ip` (`@db.Inet`) только как аудиторская
 * метка; на логику lockout оно не влияет (Req 2.13 считает по email).
 */
function extractClientIp(request: unknown): string | null {
  // Auth.js передаёт стандартный Web `Request` с `headers: Headers`.
  const headers =
    request &&
    typeof request === "object" &&
    "headers" in request &&
    request.headers instanceof Headers
      ? request.headers
      : null;
  if (!headers) {
    return null;
  }

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }

  const realIp = headers.get("x-real-ip");
  if (realIp) {
    const trimmed = realIp.trim();
    if (trimmed) {
      return trimmed;
    }
  }

  return null;
}

/**
 * Email до 254 символов и пароль 8..128 — Req 2.1.
 * `tenantSlug` — формат Hotel_Slug по Req 1.5
 *   `^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$`, длина 3..40.
 *
 * `tenantSlug` опционален: SUPER_ADMIN логинится без него.
 */
const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  tenantSlug: z
    .string()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

/**
 * SESSION_MAX_AGE_SECONDS реэкспортируется из edge-safe `auth.config.ts`
 * (единый источник правды для срока жизни JWT — Req 2.3).
 */
export { SESSION_MAX_AGE_SECONDS } from "@/auth.config";

export const { handlers, signIn, signOut, auth } = NextAuth({
  // База — edge-safe конфиг (session/jwt/pages/trustHost/callbacks).
  // Здесь поверх него добавляем Node-only Credentials-провайдер.
  ...authConfig,
  providers: [
    Credentials({
      // Эти `credentials` — только подсказка для дефолтной страницы
      // Auth.js (мы её не используем, у нас своя `/login`). Внутри
      // `authorize` поля валидируем сами через zod.
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Пароль", type: "password" },
        tenantSlug: { label: "Hotel slug", type: "text" },
      },
      async authorize(rawCreds, request) {
        const parsed = credentialsSchema.safeParse(rawCreds);
        if (!parsed.success) {
          // Невалидный формат — null. UI покажет единое сообщение
          // об ошибке (Req 2.12). Без email в корректном виде учитывать
          // попытку lockout'а нечего, поэтому просто выходим.
          return null;
        }
        const { email, password, tenantSlug } = parsed.data;

        const ip = extractClientIp(request);

        // Req 2.13 / task 2.4: если email заблокирован (≥5 неудач за 15
        // минут) — отклоняем СРАЗУ, до сверки пароля. Поэтому даже верный
        // пароль во время блокировки не пройдёт (acceptance task 2.4).
        // Саму попытку фиксируем как неуспешную: она продлевает окно
        // блокировки и оставляет аудиторский след.
        if (await isLockedOut(email)) {
          await recordAttempt(email, false, ip);
          return null;
        }

        // Резолвим тенант если slug передан. SUPER_ADMIN логинится
        // без slug → tenantId === null.
        let tenantId: string | null = null;
        if (tenantSlug) {
          const tenant = await prisma.tenant.findUnique({
            where: { slug: tenantSlug },
            select: { id: true },
          });
          if (!tenant) {
            // Не раскрываем, что именно не сошлось (Req 2.12 + Req 1.2).
            await recordAttempt(email, false, ip);
            return null;
          }
          tenantId = tenant.id;
        }

        // Ищем User по составному уникальному ключу (email, tenantId).
        //
        // Postgres-семантика: `UNIQUE (email, tenantId)` НЕ запрещает
        // несколько строк с одинаковым email и `tenantId IS NULL`,
        // т.к. NULL ≠ NULL. На практике для SUPER_ADMIN мы храним по
        // одной учётке на email — это контролируется отдельной
        // partial-unique миграцией (или валидацией Server Action).
        // Поэтому здесь — `findFirst`, а не `findUnique`: единственный
        // надёжный способ выбрать ровно одну запись по (email, tenantId)
        // когда tenantId может быть NULL.
        const user = await prisma.user.findFirst({
          where: { email, tenantId },
          select: {
            id: true,
            email: true,
            passwordHash: true,
            role: true,
            fullName: true,
            tenantId: true,
            preferredLocale: true,
            preferredTheme: true,
            isActive: true,
          },
        });

        // Деактивированные учётки трактуем как «не существует».
        if (!user || !user.isActive) {
          await recordAttempt(email, false, ip);
          return null;
        }

        // bcrypt.compare безопасен по времени (constant-time на уровне
        // совпадения hash), поэтому отсутствие user'а выше тоже
        // обрабатываем как fail без отдельного timing-channel.
        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) {
          await recordAttempt(email, false, ip);
          return null;
        }

        // Полный успех — фиксируем успешную попытку (аудиторский след,
        // на lockout не влияет, т.к. он считает только success: false).
        await recordAttempt(email, true, ip);

        // Возвращаемый объект попадёт в JWT через callback `jwt({ user })`.
        // `name` в DefaultUser трактуется как display name; берём fullName.
        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          role: user.role as Role,
          tenantId: user.tenantId,
          locale: user.preferredLocale as Locale,
          theme: user.preferredTheme as Theme,
        };
      },
    }),
  ],
  // callbacks (jwt/session) наследуются из edge-safe `authConfig`:
  // это чистые функции без обращения к БД, идентичные для Edge и Node.
});
