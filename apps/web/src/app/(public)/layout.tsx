import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { PreferencesBar } from "@/components/preferences-bar/preferences-bar";
import {
  LOCALE_COOKIE_NAME,
  THEME_COOKIE_NAME,
  parseLocaleCookie,
  parseThemeCookie,
} from "@/lib/preferences";

/**
 * Hotel PMS — layout публичной группы `(public)` (task 8.1, Req 17.5).
 *
 * Booking_Engine — публичный, БЕЗ NextAuth-сессии и без tenant-header:
 * страницы внутри `(public)/book/[hotelSlug]` сами резолвят тенант по
 * slug из параметров маршрута. Middleware пропускает `/book/*` как
 * публичный путь (см. `PUBLIC_PREFIXES`).
 *
 * Лёгкая оболочка: переключатель языка/темы (Req 17.16) + контейнер.
 * Mobile-first (Req 17.19): паддинги масштабируются, без горизонтальной
 * прокрутки.
 */
export default function PublicLayout({
  children,
}: {
  readonly children: ReactNode;
}): JSX.Element {
  const jar = cookies();
  const locale = parseLocaleCookie(jar.get(LOCALE_COOKIE_NAME)?.value);
  const theme = parseThemeCookie(jar.get(THEME_COOKIE_NAME)?.value);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <span className="text-sm font-semibold tracking-tight">
            Бронирование
          </span>
          <PreferencesBar currentLocale={locale} currentTheme={theme} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
