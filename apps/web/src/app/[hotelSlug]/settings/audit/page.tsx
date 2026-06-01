import type { Metadata } from "next";
import type { Route } from "next";
import Link from "next/link";

import { AUDIT_EVENT_TYPES, withTenant } from "@hotel-pms/db";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { AUDIT_PAGE_SIZE, readAuditLog } from "./data";
import { AuditFilterForm } from "./filter-form";

/**
 * Hotel PMS — журнал аудита `/{hotelSlug}/settings/audit` (task 13.4,
 * Req 13.5). HOTEL_OWNER своего тенанта. Фильтры (дата ≤365 дней,
 * пользователь, тип события), сортировка DESC, пагинация по 50.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Журнал аудита",
};

export const dynamic = "force-dynamic";

const MAX_AUDIT_RANGE_DAYS = 365;
const MS_PER_DAY = 86_400_000;

interface PageProps {
  readonly searchParams?: {
    readonly from?: string;
    readonly to?: string;
    readonly userId?: string;
    readonly eventType?: string;
    readonly page?: string;
  };
}

function parseDateMs(
  iso: string | undefined,
  endOfDay: boolean,
): number | undefined {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return undefined;
  }
  const ms = Date.parse(
    endOfDay ? `${iso}T23:59:59.999Z` : `${iso}T00:00:00.000Z`,
  );
  return Number.isNaN(ms) ? undefined : ms;
}

export default async function AuditPage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER")();

  const users = await withTenant(tenant.id, async (tx) =>
    tx.user.findMany({
      where: { tenantId: tenant.id },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, email: true },
    }),
  );

  let fromMs = parseDateMs(searchParams?.from, false);
  const toMs = parseDateMs(searchParams?.to, true);
  // Req 13.5: фильтр по дате ≤365 дней — клампим нижнюю границу.
  if (toMs !== undefined && fromMs !== undefined) {
    const minFrom = toMs - MAX_AUDIT_RANGE_DAYS * MS_PER_DAY;
    if (fromMs < minFrom) {
      fromMs = minFrom;
    }
  }

  const page = Number(searchParams?.page ?? "1") || 1;
  const result = await readAuditLog({
    tenantId: tenant.id,
    fromMs,
    toMs,
    userId: searchParams?.userId || undefined,
    eventType: searchParams?.eventType || undefined,
    page,
  });

  const userLabel = new Map<string, string>(
    users.map((u) => [u.id, u.fullName || u.email]),
  );

  const basePath = `/${tenant.slug}/settings/audit`;
  const buildPageHref = (p: number): Route => {
    const q = new URLSearchParams();
    if (searchParams?.from) q.set("from", searchParams.from);
    if (searchParams?.to) q.set("to", searchParams.to);
    if (searchParams?.userId) q.set("userId", searchParams.userId);
    if (searchParams?.eventType) q.set("eventType", searchParams.eventType);
    q.set("page", String(p));
    return `${basePath}?${q.toString()}` as Route;
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Журнал аудита</h1>
        <p className="text-sm text-muted-foreground">
          Все значимые действия в отеле «{tenant.name}». Записи неизменяемы.
        </p>
      </div>

      <AuditFilterForm
        basePath={basePath}
        eventTypes={AUDIT_EVENT_TYPES}
        users={users.map((u) => ({ id: u.id, label: u.fullName || u.email }))}
      />

      {result.rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
          Нет записей по выбранным фильтрам.
        </p>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Время (UTC)</TableHead>
                <TableHead>Пользователь</TableHead>
                <TableHead>Событие</TableHead>
                <TableHead>Сущность</TableHead>
                <TableHead>Результат</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono text-xs">
                    {r.occurredAt.slice(0, 19).replace("T", " ")}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.userId === "SYSTEM" || r.userId === null
                      ? "SYSTEM"
                      : (userLabel.get(r.userId) ?? r.userId.slice(0, 8))}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {r.eventType}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {r.entityType ?? "—"}
                  </TableCell>
                  <TableCell
                    className={
                      r.outcome === "SUCCESS"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-destructive"
                    }
                  >
                    {r.outcome}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Страница {result.page} из {result.totalPages} · всего{" "}
              {result.total} (по {AUDIT_PAGE_SIZE})
            </span>
            <div className="flex gap-2">
              {result.page > 1 ? (
                <Link
                  href={buildPageHref(result.page - 1)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-input px-3 py-2 hover:bg-accent"
                >
                  Назад
                </Link>
              ) : null}
              {result.page < result.totalPages ? (
                <Link
                  href={buildPageHref(result.page + 1)}
                  className="inline-flex min-h-[44px] items-center rounded-md border border-input px-3 py-2 hover:bg-accent"
                >
                  Вперёд
                </Link>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
