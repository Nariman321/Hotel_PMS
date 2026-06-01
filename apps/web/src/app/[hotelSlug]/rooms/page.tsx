import type { Metadata } from "next";
import { cookies } from "next/headers";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";
import { withTenant } from "@hotel-pms/db";

import {
  pickLocalizedName,
  translationsToMap,
} from "../_components/localized-name";
import {
  RoomTypesManager,
  type RoomTypeRow,
} from "./room-types/room-types-manager";
import {
  RoomsManager,
  type RoomRow,
  type RoomTypeOption,
} from "./rooms/rooms-manager";

/**
 * Hotel PMS — страница `/{hotelSlug}/rooms` (task 3.6, Req 14.1, 14.5,
 * 14.6).
 *
 * Server Component: грузит активные Room_Type (с переводами) и Room
 * текущего тенанта, затем рендерит клиентские менеджеры с диалогами
 * CRUD. RBAC — `requireRole("HOTEL_OWNER")` (управление номерным фондом
 * закреплено за владельцем, Req 2.6/2.7); чтение идёт внутри
 * `withTenant`, активируя RLS (Req 7.3/1.x).
 *
 * `dynamic = "force-dynamic"`: страница зависит от сессии и tenant-
 * контекста (заголовки), кэшировать её статически нельзя.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Номера",
};

export const dynamic = "force-dynamic";

export default async function RoomsPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const { roomTypes, rooms } = await withTenant(tenant.id, async (tx) => {
    const roomTypeRecords = await tx.roomType.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      orderBy: [{ code: "asc" }],
      select: {
        id: true,
        code: true,
        baseCapacity: true,
        bedType: true,
        translations: {
          select: { locale: true, name: true, description: true },
        },
      },
    });

    const roomRecords = await tx.room.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      orderBy: [{ floor: "asc" }, { number: "asc" }],
      select: {
        id: true,
        number: true,
        roomTypeId: true,
        floor: true,
        housekeepingStatus: true,
      },
    });

    return { roomTypes: roomTypeRecords, rooms: roomRecords };
  });

  // Сопоставление roomTypeId → отображаемое имя (для таблицы Room).
  const roomTypeLabelById = new Map<string, string>();
  const roomTypeRows: RoomTypeRow[] = roomTypes.map((rt) => {
    const displayName = pickLocalizedName(rt.translations, locale, rt.code);
    roomTypeLabelById.set(rt.id, displayName);
    const { names, descriptions } = translationsToMap(rt.translations);
    return {
      id: rt.id,
      code: rt.code,
      displayName,
      baseCapacity: rt.baseCapacity,
      bedType: rt.bedType,
      names,
      descriptions,
    };
  });

  const roomTypeOptions: RoomTypeOption[] = roomTypeRows.map((rt) => ({
    id: rt.id,
    label: `${rt.code} — ${rt.displayName}`,
  }));

  const roomRows: RoomRow[] = rooms.map((r) => ({
    id: r.id,
    number: r.number,
    roomTypeId: r.roomTypeId,
    roomTypeLabel: roomTypeLabelById.get(r.roomTypeId) ?? "—",
    floor: r.floor,
    housekeepingStatus: r.housekeepingStatus,
  }));

  return (
    <div className="flex flex-col gap-10">
      <RoomTypesManager rows={roomTypeRows} locale={locale} />
      <RoomsManager
        rows={roomRows}
        roomTypeOptions={roomTypeOptions}
        locale={locale}
      />
    </div>
  );
}
