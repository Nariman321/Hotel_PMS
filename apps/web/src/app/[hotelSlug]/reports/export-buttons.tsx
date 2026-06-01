/**
 * Hotel PMS — кнопки экспорта отчёта в CSV/XLSX (task 11.10, Req 15.15).
 *
 * Server Component: рендерит ссылки на route `/{slug}/reports/export` с
 * текущими параметрами. Скачивание инициирует браузер по `download`.
 */
export interface ExportButtonsProps {
  readonly slug: string;
  readonly report:
    | "occupancy"
    | "adr-revpar"
    | "daily-revenue"
    | "arrivals-departures";
  /** Query-параметры (from/to или date). */
  readonly query: Record<string, string>;
}

export function ExportButtons({
  slug,
  report,
  query,
}: ExportButtonsProps): JSX.Element {
  const base = new URLSearchParams({ report, ...query });
  const csvHref = `/${slug}/reports/export?${new URLSearchParams({ ...Object.fromEntries(base), format: "csv" }).toString()}`;
  const xlsxHref = `/${slug}/reports/export?${new URLSearchParams({ ...Object.fromEntries(base), format: "xlsx" }).toString()}`;

  return (
    <div className="flex gap-2">
      <a
        href={csvHref}
        download
        className="inline-flex min-h-[44px] items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Экспорт CSV
      </a>
      <a
        href={xlsxHref}
        download
        className="inline-flex min-h-[44px] items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Экспорт XLSX
      </a>
    </div>
  );
}
