import type { Metadata } from "next";
import { cookies } from "next/headers";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";
import { withTenant } from "@hotel-pms/db";
import { formatKzt } from "@hotel-pms/shared";

import { pickLocalizedName } from "../_components/localized-name";
import {
  RatesManager,
  type RatePlanRoomTypeOption,
  type RatePlanRow,
} from "./rates-manager";

/**
 * Hotel PMS — страница `/{hotelSlug}/rates` (task 3.6, Req 14.1, 14.5,
 * 14.6, 8.9).
 *
 * Server Component: грузит активные Rate_Plan и активные Room_Type
 * (для селекта категории и подписи в таблице) текущего тенанта, затем
 * рендерит клиентский менеджер. RBAC — `requireRole("HOTEL_OWNER")`
 * (Req 2.7: RECEPTIONIST не управляет тарифами). Цена форматируется
 * через `formatKzt` (Req 8.9: неразрывный пробел-разделитель тысяч),
 * а «сырое» значение для формы редактирования сохраняется отдельно.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Тарифы",
};

export const dynamic = "force-dynamic";

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default async function RatesPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const { ratePlans, roomTypes } = await withTenant(tenant.id, async (tx) => {
    const roomTypeRecords = await tx.roomType.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      orderBy: [{ code: "asc" }],
      select: {
        id: true,
        code: true,
        translations: {
          select: { locale: true, name: true, description: true },
        },
      },
    });

    const ratePlanRecords = await tx.ratePlan.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      orderBy: [{ validFrom: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        roomTypeId: true,
        validFrom: true,
        validTo: true,
        pricePerNight: true,
      },
    });

    return { ratePlans: ratePlanRecords, roomTypes: roomTypeRecords };
  });

  const roomTypeLabelById = new Map<string, string>();
  const roomTypeOptions: RatePlanRoomTypeOption[] = roomTypes.map((rt) => {
    const displayName = pickLocalizedName(rt.translations, locale, rt.code);
    const label = `${rt.code} — ${displayName}`;
    roomTypeLabelById.set(rt.id, label);
    return { id: rt.id, label };
  });

  const rows: RatePlanRow[] = ratePlans.map((rp) => {
    const priceRaw = rp.pricePerNight.toFixed(2);
    return {
      id: rp.id,
      name: rp.name,
      roomTypeId: rp.roomTypeId,
      roomTypeLabel: roomTypeLabelById.get(rp.roomTypeId) ?? "—",
      validFrom: isoDate(rp.validFrom),
      validTo: isoDate(rp.validTo),
      priceRaw,
      priceFormatted: `${formatKzt(priceRaw)} ₸`,
    };
  });

  return (
    <RatesManager
      rows={rows}
      roomTypeOptions={roomTypeOptions}
      locale={locale}
    />
  );
}
