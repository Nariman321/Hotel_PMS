import type { Metadata } from "next";
import { cookies } from "next/headers";

import { auth } from "@/auth";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";
import { withTenant } from "@hotel-pms/db";

import { GuestsManager, type GuestRow } from "./guests-manager";

/**
 * Hotel PMS — страница `/{hotelSlug}/guests` (tasks 3.4–3.6, Req 7.2,
 * 7.3, 14.1, 14.5, 14.6).
 *
 * Server Component: грузит последних добавленных (не анонимизированных)
 * гостей тенанта для начального списка, дальше клиентский менеджер
 * рулит поиском (`searchGuestsAction`) и CRUD. RBAC —
 * `requireRole("HOTEL_OWNER","RECEPTIONIST")` (Req 7.8: обе роли ведут
 * карточки гостей; HOUSEKEEPER не допущен, Req 2.8). Чтение — внутри
 * `withTenant` (RLS, Req 7.3).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Гости",
};

export const dynamic = "force-dynamic";

const INITIAL_LIMIT = 20;

export default async function GuestsPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "RECEPTIONIST")();
  const session = await auth();
  const canManagePii = session?.user.role === "HOTEL_OWNER";
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const guests = await withTenant(tenant.id, async (tx) =>
    tx.guest.findMany({
      where: { tenantId: tenant.id, isAnonymized: false },
      orderBy: [{ createdAt: "desc" }],
      take: INITIAL_LIMIT,
      select: {
        id: true,
        lastName: true,
        firstName: true,
        middleName: true,
        phone: true,
        email: true,
        dateOfBirth: true,
        isAnonymized: true,
      },
    }),
  );

  const initialRows: GuestRow[] = guests.map((g) => ({
    id: g.id,
    lastName: g.lastName,
    firstName: g.firstName,
    middleName: g.middleName,
    phone: g.phone,
    email: g.email,
    dateOfBirth: g.dateOfBirth
      ? g.dateOfBirth.toISOString().slice(0, 10)
      : null,
    isAnonymized: g.isAnonymized,
  }));

  return (
    <GuestsManager
      initialRows={initialRows}
      locale={locale}
      canManagePii={canManagePii}
    />
  );
}
