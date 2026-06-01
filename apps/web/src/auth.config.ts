/**
 * Hotel PMS — edge-safe Auth.js v5 config (task 2.7).
 *
 * Этот модуль содержит ТОЛЬКО ту часть конфигурации Auth.js, которая
 * безопасна для исполнения в Edge runtime (Next.js middleware):
 *   - `session` / `jwt` (стратегия, сроки жизни, sliding refresh);
 *   - `pages` (кастомная страница `/login`);
 *   - `trustHost`;
 *   - чистые `callbacks.jwt` / `callbacks.session` (только перекладывание
 *     полей токена, без обращения к БД).
 *
 * Здесь НЕТ Credentials-провайдера: он тянет `bcryptjs` и `prisma`
 * (`node:crypto`, TCP к Postgres), которые недоступны в Edge runtime.
 * Провайдер добавляется в Node-only `apps/web/src/auth.ts`, который
 * расширяет этот конфиг. Такое разделение — рекомендованный Auth.js v5
 * паттерн «split config» для безопасного использования `auth()` как
 * middleware на Edge (см. Auth.js docs «Edge compatibility»).
 *
 * Sliding refresh (Req 2.10, design.md §15.1).
 *   - `session.maxAge = 8h` (Req 2.3) — срок жизни JWT и cookie от момента
 *     последней пере-выдачи токена.
 *   - `session.updateAge = 15 мин` — как часто Auth.js при чтении сессии
 *     ПЕРЕ-ВЫДаёт JWT с новым `exp = now + maxAge`, сдвигая окно. Без
 *     явного `updateAge` дефолт Auth.js равен 24 часам — это БОЛЬШЕ
 *     `maxAge`, поэтому токен никогда не продлевался бы и 8 часов
 *     отсчитывались бы жёстко от логина (idle-timeout не работал бы).
 *     Меньший `updateAge` включает поведение «активность сдвигает окно»:
 *     пока пользователь обращается к приложению хотя бы раз в 8 часов,
 *     его сессия продлевается; при простое > 8 часов JWT истекает и
 *     middleware редиректит на `/login` (Req 2.9, 2.10).
 *
 * Module augmentation типов `User`/`Session`/`JWT` живёт в
 * `apps/web/src/types/next-auth.d.ts`.
 */

import type { NextAuthConfig } from "next-auth";

/** Срок жизни JWT-сессии — 8 часов (Req 2.3). */
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

/**
 * Интервал пере-выдачи JWT при активности — 15 минут.
 * Должен быть строго меньше `SESSION_MAX_AGE_SECONDS`, иначе sliding
 * refresh не сработает (см. комментарий в шапке файла).
 */
export const SESSION_UPDATE_AGE_SECONDS = 15 * 60;

/**
 * Edge-safe конфигурация без провайдеров. `auth.ts` (Node runtime)
 * добавит `providers: [Credentials({...})]`.
 */
export const authConfig = {
  // JWT-стратегия + httpOnly cookie. `maxAge` задаёт срок жизни JWT и
  // cookie; `updateAge` включает sliding refresh (Req 2.3, 2.10).
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
    updateAge: SESSION_UPDATE_AGE_SECONDS,
  },
  jwt: {
    maxAge: SESSION_MAX_AGE_SECONDS,
  },
  // Auth.js v5 в проде требует доверенного хоста (защита от host-header
  // подмены). Vercel выставляет корректные заголовки; для self-hosted
  // нужен AUTH_URL. `trustHost: true` — типичная настройка для Node-host.
  trustHost: true,
  pages: {
    signIn: "/login",
  },
  // Провайдеры намеренно пусты в edge-конфиге (см. шапку файла).
  providers: [],
  callbacks: {
    /**
     * Переносим доменные поля из `user` в JWT при первом входе.
     * При sliding-пере-выдаче и обычных чтениях `user === undefined`,
     * и мы просто возвращаем существующий token — поля уже в нём.
     * Чистая функция: без обращения к БД, безопасна для Edge.
     */
    jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.tenantId = user.tenantId;
        token.locale = user.locale;
        token.theme = user.theme;
      }
      return token;
    },
    /**
     * Прокидываем доменные поля из JWT в Session, чтобы Server
     * Components читали их через `await auth()` без повторного запроса
     * в Postgres. Чистая функция, безопасна для Edge.
     */
    session({ session, token }) {
      if (session.user && token) {
        session.user.id = token.sub ?? "";
        if (token.role !== undefined) {
          session.user.role = token.role;
        }
        if (token.tenantId !== undefined) {
          session.user.tenantId = token.tenantId;
        }
        if (token.locale !== undefined) {
          session.user.locale = token.locale;
        }
        if (token.theme !== undefined) {
          session.user.theme = token.theme;
        }
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
