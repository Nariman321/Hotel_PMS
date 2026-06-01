import type { Metadata } from "next";
import { cookies } from "next/headers";

import { withTenant } from "@hotel-pms/db";
import { type Locale } from "@hotel-pms/shared";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { pickLocalizedName } from "../_components/localized-name";
import {
  HousekeepingClient,
  type HousekeepingRoomView,
} from "./housekeeping-client";

/**
 * Hotel PMS — страница `/{hotelSlug}/housekeeping` (task 7.1, Req 10.1,
 * 14.6, 14.7).
 *
 * Mobile-first список номеров с текущим Housekeeping_Status и кнопками
 * перехода. Доступ: HOUSEKEEPER (основной потребитель, Req 10.1),
 * HOTEL_OWNER и RECEPTIONIST (надзор/оперативные нужды). Управление
 * OUT_OF_ORDER — только HOTEL_OWNER (Req 10.4), решается на клиенте +
 * на сервере в экшене. Чтение — внутри `withTenant` (RLS).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Уборка",
};

export const dynamic = "force-dynamic";

export default async function HousekeepingPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  const session = await requireRole(
    "HOTEL_OWNER",
    "RECEPTIONIST",
    "HOUSEKEEPER",
  )();
  const locale: Locale = parseLocaleCookie(
    cookies().get(LOCALE_COOKIE_NAME)?.value,
  );

  const rooms = await withTenant(tenant.id, async (tx) =>
    tx.room.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      orderBy: [{ floor: "asc" }, { number: "asc" }],
      select: {
        id: true,
        number: true,
        floor: true,
        housekeepingStatus: true,
        roomType: {
          select: {
            code: true,
            translations: {
              select: { locale: true, name: true, description: true },
            },
          },
        },
      },
    }),
  );

  const views: HousekeepingRoomView[] = rooms.map((r) => ({
    id: r.id,
    number: r.number,
    floor: r.floor,
    status: r.housekeepingStatus,
    roomTypeLabel: pickLocalizedName(
      r.roomType.translations,
      locale,
      r.roomType.code,
    ),
  }));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Уборка</h1>
        <p className="text-sm text-muted-foreground">
          Статусы готовности номеров. Отметьте выполненную уборку.
        </p>
      </div>
      <HousekeepingClient
        rooms={views}
        canManageOutOfOrder={session.role === "HOTEL_OWNER"}
        locale={locale}
      />
    </div>
  );
}
