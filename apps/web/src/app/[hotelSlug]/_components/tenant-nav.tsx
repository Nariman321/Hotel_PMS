"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/cn";

/**
 * Hotel PMS — навигация внутри тенанта (task 3.6, Req 14.1, 14.5, 14.6).
 *
 * Client-компонент: подсвечивает активный раздел через `usePathname`.
 * Ссылки SPA-навигации (`next/link`). На MOBILE раскладке (Req 14.6)
 * панель прокручивается по горизонтали внутри себя (`overflow-x-auto`),
 * не вызывая горизонтальной прокрутки всей страницы; touch-target ≥44px.
 *
 * Лейблы на ru — это согласуется с текущим состоянием i18n проекта
 * (полноценный next-intl приходит в task 12.8; см. комментарий в
 * `register-tenant-form.tsx`). Сообщения об ошибках уже локализованы
 * через `localize*`-функции в формах.
 */
export interface TenantNavProps {
  readonly slug: string;
}

interface NavItem {
  readonly key: string;
  readonly label: string;
  readonly href: string;
}

export function TenantNav({ slug }: TenantNavProps): JSX.Element {
  const pathname = usePathname();

  const items: readonly NavItem[] = [
    { key: "grid", label: "Шахматка", href: `/${slug}/grid` },
    { key: "rooms", label: "Номера", href: `/${slug}/rooms` },
    { key: "rates", label: "Тарифы", href: `/${slug}/rates` },
    { key: "guests", label: "Гости", href: `/${slug}/guests` },
    { key: "housekeeping", label: "Уборка", href: `/${slug}/housekeeping` },
    { key: "reports", label: "Отчёты", href: `/${slug}/reports` },
    { key: "settings", label: "Настройки", href: `/${slug}/settings` },
  ];

  return (
    <nav
      aria-label="Разделы управления отелем"
      className="flex gap-1 overflow-x-auto"
    >
      {items.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.key}
            href={item.href as Route}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-[44px] items-center whitespace-nowrap rounded-md px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
