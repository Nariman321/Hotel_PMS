import type { Metadata } from "next";
import { cookies } from "next/headers";

import { formatKzt } from "@hotel-pms/shared";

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

import { buildAdrRevparReport } from "../data";
import { defaultRange } from "../defaults";
import { ExportButtons } from "../export-buttons";
import { RangeForm } from "../range-form";
import { localizeReportError, validateDateRange } from "../report-params";

/**
 * Hotel PMS — отчёт ADR_REVPAR (task 11.2, Req 15.7, 15.8, 15.13).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — ADR и RevPAR",
};

export const dynamic = "force-dynamic";

interface PageProps {
  readonly searchParams?: { readonly from?: string; readonly to?: string };
}

export default async function AdrRevparPage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const fallback = defaultRange(tenant.timezone);
  const fromIso = searchParams?.from ?? fallback.from;
  const toIso = searchParams?.to ?? fallback.to;
  const validation = validateDateRange(fromIso, toIso);
  const basePath = `/${tenant.slug}/reports/adr-revpar`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">ADR и RevPAR</h1>
        <p className="text-sm text-muted-foreground">
          Средняя цена проданного номера и доход на доступный номер.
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
            report="adr-revpar"
            query={{ from: validation.fromIso, to: validation.toIso }}
          />
          <AdrRevparResult
            tenantId={tenant.id}
            fromIso={validation.fromIso}
            toIso={validation.toIso}
          />
        </>
      )}
    </div>
  );
}

async function AdrRevparResult({
  tenantId,
  fromIso,
  toIso,
}: {
  tenantId: string;
  fromIso: string;
  toIso: string;
}): Promise<JSX.Element> {
  const report = await buildAdrRevparReport(tenantId, fromIso, toIso);

  if (report.soldNights === 0 && report.lodgingRevenue === "0.00") {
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
          <CardDescription>ADR</CardDescription>
          <CardTitle className="text-3xl">
            {report.adr === null ? "—" : formatKzt(report.adr)}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          продано номеро-ночей: {report.soldNights}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>RevPAR</CardDescription>
          <CardTitle className="text-3xl">{formatKzt(report.revpar)}</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          доступно номеро-ночей: {report.availableNights}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardDescription>Выручка от проживания</CardDescription>
          <CardTitle className="text-2xl">
            {formatKzt(report.lodgingRevenue)}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">
          {fromIso} — {toIso}
        </CardContent>
      </Card>
    </div>
  );
}
