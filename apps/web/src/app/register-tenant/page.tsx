import type { Metadata } from "next";
import { cookies } from "next/headers";

import { PreferencesBar } from "@/components/preferences-bar/preferences-bar";
import { tPreferences } from "@/components/preferences-bar/messages";
import {
  LOCALE_COOKIE_NAME,
  THEME_COOKIE_NAME,
  parseLocaleCookie,
  parseThemeCookie,
} from "@/lib/preferences";

import { RegisterTenantForm } from "./register-tenant-form";

/**
 * Hotel PMS — `/register-tenant` (tasks 2.8, 2.10, design.md §11.1).
 *
 * Публичный экран регистрации нового тенанта. Не требует сессии и не
 * имеет tenant context (роут расположен вне группы `/{hotelSlug}/*`,
 * middleware пропускает его как публичный).
 *
 * Скоуп страницы (task 2.8): отрисовать форму, обеспечить валидацию
 * Hotel_Slug по Req 1.5 и проверку занятости slug/email с
 * локализованной ошибкой (Req 1.6, 11.3). Создание тенанта и первого
 * HOTEL_OWNER + 5 setup-флагов = false — task 2.9.
 *
 * Task 2.10 / Req 12.6: PreferencesBar в шапке страницы переключает
 * cookie-локаль и тему. Заголовок и подзаголовок локализованы по
 * cookie-локали; остальной copy переедет на полноценный next-intl в
 * task 12.8 — поля формы и серверные сообщения уже работают через
 * резерв ru/kk/en (`registration.tenant.*` ключи).
 */

export const metadata: Metadata = {
  title: "Hotel PMS — регистрация отеля",
};

export default function RegisterTenantPage(): JSX.Element {
  const jar = cookies();
  const locale = parseLocaleCookie(jar.get(LOCALE_COOKIE_NAME)?.value);
  const theme = parseThemeCookie(jar.get(THEME_COOKIE_NAME)?.value);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-stretch justify-center gap-6 px-6 py-16">
      <div className="flex justify-end">
        <PreferencesBar
          currentLocale={locale}
          currentTheme={theme}
          returnTo="/register-tenant"
        />
      </div>
      <div className="w-full">
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">
          {tPreferences("auth.register.title", locale)}
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {tPreferences("auth.register.subtitle", locale)} Slug станет частью
          адреса вида{" "}
          <span className="font-mono">app.domain.com/&#123;slug&#125;</span>.
        </p>
      </div>
      <RegisterTenantForm />
      <p className="text-xs text-neutral-500 dark:text-neutral-500">
        Уже есть аккаунт?{" "}
        <a
          href="/login"
          className="text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
        >
          Войти
        </a>
        .
      </p>
    </main>
  );
}
