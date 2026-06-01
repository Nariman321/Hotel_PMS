import type { Route } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { PreferencesBar } from "@/components/preferences-bar/preferences-bar";
import {
  LOCALE_COOKIE_NAME,
  THEME_COOKIE_NAME,
  parseLocaleCookie,
  parseThemeCookie,
} from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";

/**
 * Hotel PMS — layout панели SUPER_ADMIN `/admin/*` (task 3.7, design.md
 * §file tree, Req 2.5).
 *
 * Guard: `requireRole("SUPER_ADMIN").global()` — проверка только роли,
 * без tenant-контекста (роут не привязан к отелю). Не-SUPER_ADMIN
 * получает `AccessDeniedError` (рендерит ближайший error boundary).
 * Middleware уже требует наличие сессии для `/admin/*` (task 2.7); здесь
 * — точная проверка роли (Req 2.5/2.11).
 *
 * `/admin` не является tenant-slug, поэтому middleware не выставляет
 * `x-tenant-slug`, а `resolveTenant()` здесь НЕ вызывается.
 */
export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  readonly children: ReactNode;
}): Promise<JSX.Element> {
  await requireRole("SUPER_ADMIN").global();

  const jar = cookies();
  const locale = parseLocaleCookie(jar.get(LOCALE_COOKIE_NAME)?.value);
  const theme = parseThemeCookie(jar.get(THEME_COOKIE_NAME)?.value);

  const navItems: ReadonlyArray<{ href: string; label: string }> = [
    { href: "/admin/subscriptions", label: "Планы подписки" },
    { href: "/admin/tenants", label: "Тенанты" },
    { href: "/admin/backups", label: "Резервные копии" },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-lg font-semibold tracking-tight">
                Hotel PMS — администрирование
              </p>
              <p className="text-xs text-muted-foreground">SUPER_ADMIN</p>
            </div>
            <PreferencesBar currentLocale={locale} currentTheme={theme} />
          </div>
          <nav
            aria-label="Разделы администрирования"
            className="flex gap-1 overflow-x-auto"
          >
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href as Route}
                className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-md px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
