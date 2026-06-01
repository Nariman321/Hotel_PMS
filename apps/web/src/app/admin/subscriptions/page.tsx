import type { Metadata } from "next";
import { cookies } from "next/headers";

import { prisma } from "@hotel-pms/db";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";

import {
  SubscriptionsManager,
  type SubscriptionPlanRow,
} from "./subscriptions-manager";

/**
 * Hotel PMS — страница `/admin/subscriptions` (task 3.7, Req 11.4).
 *
 * Server Component: SUPER_ADMIN видит список планов подписки с числом
 * тенантов на каждом. Guard повторяет layout (`requireRole("SUPER_ADMIN")
 * .global()`) — defense-in-depth + явный отказ до запроса. Планы —
 * глобальная таблица, читаем через глобальный `prisma` (без RLS).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Планы подписки",
};

export const dynamic = "force-dynamic";

export default async function AdminSubscriptionsPage(): Promise<JSX.Element> {
  await requireRole("SUPER_ADMIN").global();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const plans = await prisma.subscriptionPlan.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      userLimit: true,
      roomLimit: true,
      monthlyPriceKzt: true,
      isActive: true,
      _count: { select: { tenants: true } },
    },
  });

  const rows: SubscriptionPlanRow[] = plans.map((p) => ({
    id: p.id,
    name: p.name,
    userLimit: p.userLimit,
    roomLimit: p.roomLimit,
    monthlyPriceKzt: p.monthlyPriceKzt,
    isActive: p.isActive,
    tenantCount: p._count.tenants,
  }));

  return <SubscriptionsManager rows={rows} locale={locale} />;
}
