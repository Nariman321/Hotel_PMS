import type { Metadata } from "next";
import type { Route } from "next";
import Link from "next/link";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

/**
 * Hotel PMS — индекс отчётов `/{hotelSlug}/reports` (task 11.1, Req 15.1,
 * 15.2). Доступ только HOTEL_OWNER (и SUPER_ADMIN на чтение, Req 15.2).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Отчёты",
};

export const dynamic = "force-dynamic";

export default async function ReportsIndexPage(): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();

  const reports: ReadonlyArray<{
    href: string;
    title: string;
    description: string;
  }> = [
    {
      href: `/${tenant.slug}/reports/occupancy`,
      title: "Загрузка (Occupancy)",
      description: "Процент занятости номерного фонда за период.",
    },
    {
      href: `/${tenant.slug}/reports/adr-revpar`,
      title: "ADR и RevPAR",
      description: "Средняя цена номера и доход на доступный номер.",
    },
    {
      href: `/${tenant.slug}/reports/daily-revenue`,
      title: "Дневная выручка",
      description: "Выручка по дням с разбивкой по методам оплаты.",
    },
    {
      href: `/${tenant.slug}/reports/shift`,
      title: "Отчёт по смене",
      description: "Оплаты и сторно конкретного администратора за смену.",
    },
    {
      href: `/${tenant.slug}/reports/arrivals-departures`,
      title: "Заезды и выезды",
      description: "Списки заездов и выездов на выбранную дату.",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Отчёты</h1>
        <p className="text-sm text-muted-foreground">
          KPI и операционные отчёты отеля «{tenant.name}».
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {reports.map((r) => (
          <Link
            key={r.href}
            href={r.href as Route}
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Card className="h-full transition-colors hover:bg-accent">
              <CardHeader>
                <CardTitle>{r.title}</CardTitle>
                <CardDescription>{r.description}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
