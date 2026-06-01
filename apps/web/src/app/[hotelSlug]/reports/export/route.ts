import { type NextRequest } from "next/server";

import { isAccessDeniedError, requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  adrRevparDataset,
  arrivalsDeparturesDataset,
  dailyRevenueDataset,
  occupancyDataset,
  type ReportDataset,
} from "../export-dataset";
import { toCsvWithBom } from "../export-csv";
import { datasetToXlsx } from "../export-xlsx";
import { isValidIsoDate, validateDateRange } from "../report-params";

/**
 * Hotel PMS — экспорт отчётов CSV/XLSX (task 11.10, Req 15.1, 15.2,
 * 15.15). GET `/{hotelSlug}/reports/export?report=...&format=csv|xlsx&...`.
 *
 * Доступ — HOTEL_OWNER / SUPER_ADMIN (Req 15.1, 15.2). Диапазон/дата
 * валидируются как на страницах. CSV — UTF-8 + BOM, разделитель `,`;
 * XLSX — суммы числами с точкой (Req 15.15).
 */

export const dynamic = "force-dynamic";

async function buildDataset(
  tenantId: string,
  timezone: string,
  params: URLSearchParams,
): Promise<ReportDataset | { error: string }> {
  const report = params.get("report");
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const date = params.get("date") ?? "";

  if (
    report === "occupancy" ||
    report === "adr-revpar" ||
    report === "daily-revenue"
  ) {
    const v = validateDateRange(from, to);
    if (!v.ok) {
      return { error: v.error };
    }
    if (report === "occupancy") {
      return occupancyDataset(tenantId, v.fromIso, v.toIso);
    }
    if (report === "adr-revpar") {
      return adrRevparDataset(tenantId, v.fromIso, v.toIso);
    }
    return dailyRevenueDataset(tenantId, v.fromIso, v.toIso, timezone);
  }

  if (report === "arrivals-departures") {
    if (!isValidIsoDate(date)) {
      return { error: "errors.reports.dateInvalid" };
    }
    return arrivalsDeparturesDataset(tenantId, date);
  }

  return { error: "errors.reports.unknown" };
}

export async function GET(request: NextRequest): Promise<Response> {
  let tenant;
  try {
    tenant = await resolveTenant();
    await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();
  } catch (err) {
    if (isAccessDeniedError(err)) {
      return new Response("Forbidden", { status: 403 });
    }
    throw err;
  }

  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "xlsx" ? "xlsx" : "csv";

  const dataset = await buildDataset(tenant.id, tenant.timezone, params);
  if ("error" in dataset) {
    return new Response(dataset.error, { status: 400 });
  }

  const filename = `${dataset.title}`;

  if (format === "xlsx") {
    const buffer = await datasetToXlsx(dataset);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
      },
    });
  }

  const csv = toCsvWithBom(dataset.header, dataset.rows);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.csv"`,
    },
  });
}
