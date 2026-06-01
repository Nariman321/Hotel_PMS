import type { Metadata } from "next";
import { cookies } from "next/headers";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { buildOccupancyReport } from "../data";
import { defaultRange } from "../defaults";
import { ExportButtons } from "../export-buttons";
import { RangeForm } from "../range-form";
import { localizeReportError, validateDateRange } from "../report-params";

/**
 * Hotel PMS — отчёт OCCUPANCY `/{hotelSlug}/reports/occupancy` (task 11.1,
 * Req 15.4, 15.5, 15.6, 15.13). HOTEL_OWNER / SUPER_ADMIN (Req 15.1, 15.2).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Загрузка",
};

export const dynamic = "force-dynamic";

interface PageProps {
  readonly searchParams?: { readonly from?: string; readonly to?: string };
}

export default async function OccupancyPage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const fallback = defaultRange(tenant.timezone);
  const fromIso = searchParams?.from ?? fallback.from;
  const toIso = searchParams?.to ?? fallback.to;
  const validation = validateDateRange(fromIso, toIso);

  const basePath = `/${tenant.slug}/reports/occupancy`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Загрузка</h1>
        <p className="text-sm text-muted-foreground">
          Процент занятости номерного фонда за выбранный период.
        </p>
      </div>

      <RangeForm
        basePath={basePath}
        defaultFrom={fallback.from}
        defaultTo={fallback.to}
      />

      {!validation.ok ? (
        <p role="alert" className="text-sm text-destructive">
          {localizeReportError(validation.error, locale)}
        </p>
      ) : (
        <>
          <ExportButtons
            slug={tenant.slug}
            report="occupancy"
            query={{ from: validation.fromIso, to: validation.toIso }}
          />
          <OccupancyResult
            tenantId={tenant.id}
            fromIso={validation.fromIso}
            toIso={validation.toIso}
          />
        </>
      )}
    </div>
  );
}

async function OccupancyResult({
  tenantId,
  fromIso,
  toIso,
}: {
  tenantId: string;
  fromIso: string;
  toIso: string;
}): Promise<JSX.Element> {
  const report = await buildOccupancyReport(tenantId, fromIso, toIso);

  if (report.available === 0) {
    return (
      <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
        Нет данных за выбранный период.
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Card>
        <CardHeader>
          <CardDescription>Загрузка</CardDescription>
          <CardTitle className="text-3xl">{report.occupancyPercent}%</CardTitle>
        </CardHeader>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Продано номеро-ночей</CardDescription>
          <CardTitle className="text-3xl">{report.sold}</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          за {fromIso} — {toIso}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Доступно номеро-ночей</CardDescription>
          <CardTitle className="text-3xl">{report.available}</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          без учёта OUT_OF_ORDER
        </CardContent>
      </Card>
    </div>
  );
}
