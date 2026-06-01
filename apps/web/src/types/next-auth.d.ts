/**
 * Hotel PMS — Auth.js v5 type augmentation (task 2.3).
 *
 * Расширяем стандартные типы `User`, `Session` и `JWT` доменными
 * полями, которые мы кладём в JWT-токен на этапе `authorize` и
 * читаем в Server Components / Server Actions через `auth()`.
 *
 *   - `role`     — Role enum из Prisma (SUPER_ADMIN | HOTEL_OWNER |
 *                  RECEPTIONIST | HOUSEKEEPER), нужен для RBAC-проверок
 *                  (Req 2.4–2.8).
 *   - `tenantId` — UUID тенанта или `null` для SUPER_ADMIN. Используется
 *                  Tenant_Resolver и для проверки cross-tenant access
 *                  (Req 1.10, 2.6).
 *   - `locale`   — preferredLocale пользователя для next-intl
 *                  (Req 12.1, 12.5).
 *   - `theme`    — preferredTheme для next-themes (Req 14.2–14.4).
 *
 * NextAuth требует объявления через `declare module`, чтобы TypeScript
 * подхватил расширения по всему апу. Файл должен попасть в `tsconfig`
 * include — он уже включён через `src/**/ /*.ts`.
 */

import type { DefaultSession, DefaultUser } from "next-auth";
// Импорт необходим для активации module augmentation `next-auth/jwt`.
import type {} from "next-auth/jwt";

import type { Role, Locale, Theme } from "@hotel-pms/db";

declare module "next-auth" {
  /**
   * Объект, который возвращает `authorize` колбэк Credentials-провайдера.
   * Auth.js дальше передаёт его в `jwt({ user })` callback.
   */
  interface User extends DefaultUser {
    role: Role;
    tenantId: string | null;
    locale: Locale;
    theme: Theme;
  }

  /**
   * Сессия, которую читают Server Components через `await auth()`.
   * `user.id` гарантированно строка — её мы переносим из `token.sub`.
   */
  interface Session {
    user: DefaultSession["user"] & {
      id: string;
      role: Role;
      tenantId: string | null;
      locale: Locale;
      theme: Theme;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: Role;
    tenantId?: string | null;
    locale?: Locale;
    theme?: Theme;
  }
}
