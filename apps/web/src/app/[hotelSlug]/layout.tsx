import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { LocaleSwitcher } from "@/components/locale/locale-switcher";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { resolveTenant } from "@/lib/tenant";

import { TenantNav } from "./_components/tenant-nav";

/**
 * Hotel PMS — layout тенанта `/{hotelSlug}/*` (task 3.6, Req 14.1, 14.5,
 * 14.6).
 *
 * Общая «оболочка» для всех страниц управления отелем: шапка с названием
 * отеля, навигация по разделам и переключатели темы (next-themes,
 * task 12.3) и языка (next-intl cookie, task 12.8). `resolveTenant()`
 * выполняет Tenant_Resolver + `notFound()` для неизвестного slug
 * (Req 1.2); auth guard уже отработал в middleware (task 2.7).
 *
 * Адаптивность (Req 14.5, 14.6): контейнер `max-w-6xl`; на MOBILE шапка
 * переносит элементы (flex-wrap), навигация скроллится внутри себя.
 */
export default async function TenantLayout({
  children,
}: {
  readonly children: ReactNode;
}): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  const jar = cookies();
  const locale = parseLocaleCookie(jar.get(LOCALE_COOKIE_NAME)?.value);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold tracking-tight">
                {tenant.name}
              </p>
              <p className="text-xs text-muted-foreground">
                <span className="font-mono">{tenant.slug}</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <LocaleSwitcher current={locale} />
              <ThemeToggle locale={locale} />
            </div>
          </div>
          <TenantNav slug={tenant.slug} />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
