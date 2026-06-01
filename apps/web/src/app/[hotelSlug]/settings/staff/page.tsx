import type { Metadata } from "next";
import { cookies } from "next/headers";

import { withTenant } from "@hotel-pms/db";
import { formatDateTime } from "@hotel-pms/shared";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  StaffManager,
  type PendingInvite,
  type StaffMember,
} from "./staff-manager";

/**
 * Hotel PMS — управление сотрудниками `/{hotelSlug}/settings/staff`
 * (tasks 10.7, 10.9). HOTEL_OWNER. Приглашения + список сотрудников.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Сотрудники",
};

export const dynamic = "force-dynamic";

export default async function StaffPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const { invites, members } = await withTenant(tenant.id, async (tx) => {
    const inviteRows = await tx.invitation.findMany({
      where: { tenantId: tenant.id, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, role: true, expiresAt: true },
    });
    const memberRows = await tx.user.findMany({
      where: {
        tenantId: tenant.id,
        role: { in: ["RECEPTIONIST", "HOUSEKEEPER"] },
      },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, email: true, role: true },
    });
    return { invites: inviteRows, members: memberRows };
  });

  const inviteRows: PendingInvite[] = invites.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role,
    expiresAt: formatDateTime(i.expiresAt, tenant.timezone),
  }));
  const memberRows: StaffMember[] = members.map((m) => ({
    id: m.id,
    fullName: m.fullName,
    email: m.email,
    role: m.role,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Сотрудники</h1>
        <p className="text-sm text-muted-foreground">
          Приглашение и управление персоналом отеля «{tenant.name}».
        </p>
      </div>
      <StaffManager invites={inviteRows} members={memberRows} locale={locale} />
    </div>
  );
}
