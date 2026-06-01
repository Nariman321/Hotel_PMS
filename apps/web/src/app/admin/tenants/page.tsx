import type { Metadata } from "next";
import { cookies } from "next/headers";

import { prisma } from "@hotel-pms/db";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";

import {
  TenantsManager,
  type AdminTenantRow,
  type PlanOption,
} from "./tenants-manager";

/**
 * Hotel PMS — страница `/admin/tenants` (task 3.7, Req 11.6).
 *
 * Server Component: SUPER_ADMIN видит все тенанты с их текущим планом и
 * может назначить активный план (assign). Tenant и SubscriptionPlan —
 * глобальные таблицы, читаем глобальным `prisma`. Guard повторяет layout.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Тенанты",
};

export const dynamic = "force-dynamic";

export default async function AdminTenantsPage(): Promise<JSX.Element> {
  await requireRole("SUPER_ADMIN").global();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const [tenants, activePlans] = await Promise.all([
    prisma.tenant.findMany({
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        subscriptionPlanId: true,
        subscriptionPlan: { select: { name: true } },
      },
    }),
    prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true, roomLimit: true, userLimit: true },
    }),
  ]);

  const rows: AdminTenantRow[] = tenants.map((t) => ({
    id: t.id,
    slug: t.slug,
    name: t.name,
    planId: t.subscriptionPlanId,
    planName: t.subscriptionPlan?.name ?? null,
  }));

  const planOptions: PlanOption[] = activePlans.map((p) => ({
    id: p.id,
    label: `${p.name} (${p.roomLimit} номеров, ${p.userLimit} польз.)`,
  }));

  return (
    <TenantsManager rows={rows} planOptions={planOptions} locale={locale} />
  );
}
