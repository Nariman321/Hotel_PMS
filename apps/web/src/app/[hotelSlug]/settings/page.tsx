import type { Metadata } from "next";
import type { Route } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { prisma } from "@hotel-pms/db";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { BookingEngineForm } from "./booking-engine-form";

/**
 * Hotel PMS — страница настроек тенанта `/{hotelSlug}/settings` (task
 * 8.11). Пока содержит переключатель Booking_Engine (HOTEL_OWNER).
 * Расширяется другими настройками по мере необходимости.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Настройки",
};

export const dynamic = "force-dynamic";

export default async function SettingsPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER")();

  const row = await prisma.tenant.findUnique({
    where: { id: tenant.id },
    select: { bookingEngineEnabled: true },
  });

  // Публичная ссылка booking-движка. Хост берём из заголовков запроса
  // (за прокси — x-forwarded-host); для отображения этого достаточно.
  const h = headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "app.domain.com";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const publicUrl = `${proto}://${host}/book/${tenant.slug}`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Настройки</h1>
        <p className="text-sm text-muted-foreground">
          Параметры отеля «{tenant.name}».
        </p>
      </div>
      <BookingEngineForm
        enabled={row?.bookingEngineEnabled ?? false}
        publicUrl={publicUrl}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href={`/${tenant.slug}/settings/staff` as Route}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Card className="h-full transition-colors hover:bg-accent">
            <CardHeader>
              <CardTitle>Сотрудники</CardTitle>
              <CardDescription>
                Приглашение администраторов и горничных, отзыв приглашений.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link
          href={`/${tenant.slug}/settings/audit` as Route}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Card className="h-full transition-colors hover:bg-accent">
            <CardHeader>
              <CardTitle>Журнал аудита</CardTitle>
              <CardDescription>
                История значимых действий в отеле с фильтрами.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>
    </div>
  );
}
