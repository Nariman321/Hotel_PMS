import type { Metadata } from "next";
import { cookies } from "next/headers";

import { formatKzt } from "@hotel-pms/shared";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { buildDailyRevenueReport } from "../data";
import { defaultRange } from "../defaults";
import { ExportButtons } from "../export-buttons";
import { RangeForm } from "../range-form";
import { localizeReportError, validateDateRange } from "../report-params";

/**
 * Hotel PMS — отчёт DAILY_REVENUE (task 11.3, Req 15.9, 15.13).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Дневная выручка",
};

export const dynamic = "force-dynamic";

interface PageProps {
  readonly searchParams?: { readonly from?: string; readonly to?: string };
}

export default async function DailyRevenuePage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const fallback = defaultRange(tenant.timezone);
  const fromIso = searchParams?.from ?? fallback.from;
  const toIso = searchParams?.to ?? fallback.to;
  const validation = validateDateRange(fromIso, toIso);
  const basePath = `/${tenant.slug}/reports/daily-revenue`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Дневная выручка
        </h1>
        <p className="text-sm text-muted-foreground">
          Выручка по дням с разбивкой по методам оплаты (с учётом сторно).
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
            report="daily-revenue"
            query={{ from: validation.fromIso, to: validation.toIso }}
          />
          <DailyRevenueResult
            tenantId={tenant.id}
            fromIso={validation.fromIso}
            toIso={validation.toIso}
            timezone={tenant.timezone}
          />
        </>
      )}
    </div>
  );
}

async function DailyRevenueResult({
  tenantId,
  fromIso,
  toIso,
  timezone,
}: {
  tenantId: string;
  fromIso: string;
  toIso: string;
  timezone: string;
}): Promise<JSX.Element> {
  const report = await buildDailyRevenueReport(
    tenantId,
    fromIso,
    toIso,
    timezone,
  );

  const hasAny = report.rows.some((r) => !r.total.isZero());
  if (!hasAny) {
    return (
      <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
        Нет данных за выбранный период.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Дата</TableHead>
          <TableHead className="text-right">Наличные</TableHead>
          <TableHead className="text-right">Карта</TableHead>
          <TableHead className="text-right">Перевод</TableHead>
          <TableHead className="text-right">Kaspi</TableHead>
          <TableHead className="text-right">Итого</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.rows
          .filter((r) => !r.total.isZero())
          .map((r) => (
            <TableRow key={r.dayIso}>
              <TableCell className="font-mono text-xs">{r.dayIso}</TableCell>
              <TableCell className="text-right">{formatKzt(r.cash)}</TableCell>
              <TableCell className="text-right">{formatKzt(r.card)}</TableCell>
              <TableCell className="text-right">
                {formatKzt(r.bankTransfer)}
              </TableCell>
              <TableCell className="text-right">{formatKzt(r.kaspi)}</TableCell>
              <TableCell className="text-right font-medium">
                {formatKzt(r.total)}
              </TableCell>
            </TableRow>
          ))}
        <TableRow>
          <TableCell className="font-semibold">Итого за период</TableCell>
          <TableCell className="text-right font-semibold">
            {formatKzt(report.totals.cash)}
          </TableCell>
          <TableCell className="text-right font-semibold">
            {formatKzt(report.totals.card)}
          </TableCell>
          <TableCell className="text-right font-semibold">
            {formatKzt(report.totals.bankTransfer)}
          </TableCell>
          <TableCell className="text-right font-semibold">
            {formatKzt(report.totals.kaspi)}
          </TableCell>
          <TableCell className="text-right font-semibold">
            {formatKzt(report.totals.total)}
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}
