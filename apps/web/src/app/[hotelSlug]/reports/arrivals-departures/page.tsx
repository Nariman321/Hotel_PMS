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

import {
  buildArrivalsDeparturesReport,
  type ArrivalDepartureRow,
} from "../data";
import { todayIso } from "../defaults";
import { DateForm } from "./date-form";
import { ExportButtons } from "../export-buttons";
import { isValidIsoDate, localizeReportError } from "../report-params";

/**
 * Hotel PMS — отчёт ARRIVALS_DEPARTURES (task 11.5, Req 15.12, 15.13).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Заезды и выезды",
};

export const dynamic = "force-dynamic";

interface PageProps {
  readonly searchParams?: { readonly date?: string };
}

export default async function ArrivalsDeparturesPage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const fallbackDate = todayIso(tenant.timezone);
  const dateIso = searchParams?.date ?? fallbackDate;
  const basePath = `/${tenant.slug}/reports/arrivals-departures`;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Заезды и выезды
        </h1>
        <p className="text-sm text-muted-foreground">
          Списки заездов и выездов на выбранную дату.
        </p>
      </div>

      <DateForm basePath={basePath} defaultDate={fallbackDate} />

      {!isValidIsoDate(dateIso) ? (
        <p role="alert" className="text-sm text-destructive">
          {localizeReportError("errors.reports.dateInvalid", locale)}
        </p>
      ) : (
        <>
          <ExportButtons
            slug={tenant.slug}
            report="arrivals-departures"
            query={{ date: dateIso }}
          />
          <ArrivalsDeparturesResult tenantId={tenant.id} dateIso={dateIso} />
        </>
      )}
    </div>
  );
}

async function ArrivalsDeparturesResult({
  tenantId,
  dateIso,
}: {
  tenantId: string;
  dateIso: string;
}): Promise<JSX.Element> {
  const report = await buildArrivalsDeparturesReport(tenantId, dateIso);

  return (
    <div className="flex flex-col gap-8">
      <ListSection title={`Заезды на ${dateIso}`} rows={report.arrivals} />
      <ListSection title={`Выезды на ${dateIso}`} rows={report.departures} />
    </div>
  );
}

function ListSection({
  title,
  rows,
}: {
  title: string;
  rows: readonly ArrivalDepartureRow[];
}): JSX.Element {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          Нет данных.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Гость</TableHead>
              <TableHead>Номер</TableHead>
              <TableHead className="text-right">Гостей</TableHead>
              <TableHead className="text-right">Остаток</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.reservationId}>
                <TableCell className="font-medium">{r.guestName}</TableCell>
                <TableCell className="font-mono text-xs">
                  {r.roomNumber}
                </TableCell>
                <TableCell className="text-right">{r.guestsCount}</TableCell>
                <TableCell className="text-right">
                  {formatKzt(r.outstandingBalance)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
