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
import { sanitizeReturnTo } from "@/lib/return-to";

import { LoginForm } from "./login-form";

/**
 * Hotel PMS — `/login` (tasks 2.3, 2.7, 2.10).
 *
 * Минимальная страница логина. Полированная вёрстка появится в фазе 12
 * после shadcn/ui. Сейчас это server-render заглушка, которая держит
 * клиентскую `LoginForm` для обработки `useFormState`.
 *
 * `searchParams.returnTo` (Req 2.10) — сюда middleware кладёт исходный
 * URL, когда сессия истекает/отсутствует на защищённом маршруте. Также
 * поддерживаем `callbackUrl` — дефолтное имя Auth.js. Значение проходит
 * через `sanitizeReturnTo` (anti open-redirect): принимаются только
 * внутренние относительные пути, всё остальное → безопасный `/`
 * (см. `@/lib/return-to`). Очищенный путь кладём в скрытое поле формы и
 * после успешного входа Auth.js редиректит на него.
 *
 * Task 2.10: PreferencesBar (переключатели темы и языка) рендерится в
 * шапке страницы. Read-only локаль и тема приходят из cookie через
 * `cookies()` — Server Action этих переключателей пишет cookie и
 * редиректит обратно на текущий URL, так что `returnTo` не теряется.
 * Заголовок и подзаголовок локализованы по cookie-локали (Req 12.6),
 * остальные строки переедут на полноценный next-intl в task 12.8.
 */

export const metadata: Metadata = {
  title: "Hotel PMS — вход",
};

interface LoginPageProps {
  searchParams: { returnTo?: string; callbackUrl?: string };
}

export default function LoginPage({
  searchParams,
}: LoginPageProps): JSX.Element {
  // Поддерживаем оба имени параметра: NextAuth по умолчанию использует
  // `callbackUrl`; Req 2.10 говорит про `returnTo`. Санитайзер отсекает
  // open-redirect (внешние/протокол-относительные/малформенные URL → "/").
  const redirectTo = sanitizeReturnTo(
    searchParams.returnTo ?? searchParams.callbackUrl,
  );

  const jar = cookies();
  const locale = parseLocaleCookie(jar.get(LOCALE_COOKIE_NAME)?.value);
  const theme = parseThemeCookie(jar.get(THEME_COOKIE_NAME)?.value);

  // PreferencesBar возвращает пользователя на тот же URL после смены
  // темы/языка. `?returnTo=` сохраняем — иначе цикл выбора темы
  // потерял бы исходный путь, на который middleware вёл при истёкшей
  // сессии (Req 2.10).
  const preferencesReturnTo = sanitizeReturnTo(
    `/login${redirectTo === "/" ? "" : `?returnTo=${encodeURIComponent(redirectTo)}`}`,
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-stretch justify-center gap-6 px-6 py-16">
      <div className="flex justify-end">
        <PreferencesBar
          currentLocale={locale}
          currentTheme={theme}
          returnTo={preferencesReturnTo}
        />
      </div>
      <div className="w-full">
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">
          {tPreferences("auth.login.title", locale)}
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {tPreferences("auth.login.subtitle", locale)}
        </p>
      </div>
      <LoginForm redirectTo={redirectTo} />
    </main>
  );
}
