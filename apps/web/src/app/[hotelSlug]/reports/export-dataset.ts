import "server-only";

import {
  buildAdrRevparReport,
  buildArrivalsDeparturesReport,
  buildDailyRevenueReport,
  buildOccupancyReport,
} from "./data";

/**
 * Hotel PMS — сборка табличных датасетов отчётов для экспорта CSV/XLSX
 * (task 11.10, Req 15.15). Каждый отчёт приводится к `{ header, rows }`,
 * где суммы — числа с точкой как десятичным разделителем (Req 15.15).
 */

export interface ReportDataset {
  readonly title: string;
  readonly header: readonly string[];
  readonly rows: readonly (readonly (string | number)[])[];
}

/** Тип отчёта для экспорта (диапазонные отчёты + arrivals по дате). */
export type ExportableReport =
  | "occupancy"
  | "adr-revpar"
  | "daily-revenue"
  | "arrivals-departures";

export async function occupancyDataset(
  tenantId: string,
  fromIso: string,
  toIso: string,
): Promise<ReportDataset> {
  const r = await buildOccupancyReport(tenantId, fromIso, toIso);
  return {
    title: "occupancy",
    header: [
      "from",
      "to",
      "sold_room_nights",
      "available_room_nights",
      "occupancy_percent",
    ],
    rows: [[r.fromIso, r.toIso, r.sold, r.available, r.occupancyPercent]],
  };
}

export async function adrRevparDataset(
  tenantId: string,
  fromIso: string,
  toIso: string,
): Promise<ReportDataset> {
  const r = await buildAdrRevparReport(tenantId, fromIso, toIso);
  return {
    title: "adr-revpar",
    header: [
      "from",
      "to",
      "sold_room_nights",
      "available_room_nights",
      "lodging_revenue",
      "adr",
      "revpar",
    ],
    rows: [
      [
        r.fromIso,
        r.toIso,
        r.soldNights,
        r.availableNights,
        r.lodgingRevenue,
        r.adr ?? "",
        r.revpar,
      ],
    ],
  };
}

export async function dailyRevenueDataset(
  tenantId: string,
  fromIso: string,
  toIso: string,
  timezone: string,
): Promise<ReportDataset> {
  const r = await buildDailyRevenueReport(tenantId, fromIso, toIso, timezone);
  const rows = r.rows.map((row) => [
    row.dayIso,
    row.cash.toFixed(2),
    row.card.toFixed(2),
    row.bankTransfer.toFixed(2),
    row.kaspi.toFixed(2),
    row.total.toFixed(2),
  ]);
  rows.push([
    "TOTAL",
    r.totals.cash.toFixed(2),
    r.totals.card.toFixed(2),
    r.totals.bankTransfer.toFixed(2),
    r.totals.kaspi.toFixed(2),
    r.totals.total.toFixed(2),
  ]);
  return {
    title: "daily-revenue",
    header: ["date", "cash", "card", "bank_transfer", "kaspi", "total"],
    rows,
  };
}

export async function arrivalsDeparturesDataset(
  tenantId: string,
  dateIso: string,
): Promise<ReportDataset> {
  const r = await buildArrivalsDeparturesReport(tenantId, dateIso);
  const rows: (string | number)[][] = [];
  for (const a of r.arrivals) {
    rows.push([
      "ARRIVAL",
      a.reservationId,
      a.guestName,
      a.roomNumber,
      a.guestsCount,
      a.outstandingBalance,
    ]);
  }
  for (const d of r.departures) {
    rows.push([
      "DEPARTURE",
      d.reservationId,
      d.guestName,
      d.roomNumber,
      d.guestsCount,
      d.outstandingBalance,
    ]);
  }
  return {
    title: `arrivals-departures-${dateIso}`,
    header: [
      "kind",
      "reservation_id",
      "guest",
      "room",
      "guests",
      "outstanding_balance",
    ],
    rows,
  };
}
