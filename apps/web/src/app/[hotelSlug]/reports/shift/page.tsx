import type { Metadata } from "next";
import { cookies } from "next/headers";

import { withTenant } from "@hotel-pms/db";
import { formatKzt } from "@hotel-pms/shared";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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

import { buildShiftReport } from "../data";
import { ShiftForm, type ReceptionistOption } from "./shift-form";
import { localizeReportError, validateShiftInterval } from "../report-params";

/**
 * Hotel PMS — отчёт SHIFT_REPORT (task 11.4, Req 15.10, 15.11, 15.13).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Отчёт по смене",
};

export const dynamic = "force-dynamic";

interface PageProps {
  readonly searchParams?: {
    readonly userId?: string;
    readonly from?: string;
    readonly to?: string;
  };
}

export default async function ShiftPage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "SUPER_ADMIN")();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const receptionistRows = await withTenant(tenant.id, async (tx) =>
    tx.user.findMany({
      where: { tenantId: tenant.id, role: "RECEPTIONIST", isActive: true },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, email: true },
    }),
  );
  const receptionists: ReceptionistOption[] = receptionistRows.map((u) => ({
    id: u.id,
    label: u.fullName || u.email,
  }));

  const basePath = `/${tenant.slug}/reports/shift`;

  // Дефолтный интервал — последние 8 часов (datetime-local формат).
  const now = new Date();
  const toLocal = (d: Date): string => d.toISOString().slice(0, 16);
  const defaultTo = toLocal(now);
  const defaultFrom = toLocal(new Date(now.getTime() - 8 * 60 * 60 * 1000));

  const userId = searchParams?.userId;
  const fromRaw = searchParams?.from;
  const toRaw = searchParams?.to;

  let body: JSX.Element | null = null;
  if (userId && fromRaw && toRaw) {
    const validation = validateShiftInterval(fromRaw, toRaw);
    if (!validation.ok) {
      body = (
        <p role="alert" className="text-sm text-destructive">
          {localizeReportError(validation.error, locale)}
        </p>
      );
    } else {
      body = (
        <ShiftResult
          tenantId={tenant.id}
          userId={userId}
          fromMs={validation.fromMs}
          toMs={validation.toMs}
        />
      );
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Отчёт по смене
        </h1>
        <p className="text-sm text-muted-foreground">
          Оплаты и сторнирования администратора за выбранный интервал (≤48 ч).
        </p>
      </div>

      <ShiftForm
        basePath={basePath}
        receptionists={receptionists}
        defaultFrom={defaultFrom}
        defaultTo={defaultTo}
      />

      {body}
    </div>
  );
}

async function ShiftResult({
  tenantId,
  userId,
  fromMs,
  toMs,
}: {
  tenantId: string;
  userId: string;
  fromMs: number;
  toMs: number;
}): Promise<JSX.Element> {
  const report = await buildShiftReport(tenantId, userId, fromMs, toMs);

  if (report.rows.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
        Нет оплат за выбранный интервал.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-4">
        <Totals label="Наличные" value={formatKzt(report.totals.cash)} />
        <Totals label="Карта" value={formatKzt(report.totals.card)} />
        <Totals label="Перевод" value={formatKzt(report.totals.bankTransfer)} />
        <Totals label="Kaspi" value={formatKzt(report.totals.kaspi)} />
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Время</TableHead>
            <TableHead>Метод</TableHead>
            <TableHead>Тип</TableHead>
            <TableHead className="text-right">Сумма</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {report.rows.map((r, i) => (
            <TableRow key={`${r.registeredAt}-${i}`}>
              <TableCell className="font-mono text-xs">
                {r.registeredAt.slice(0, 16).replace("T", " ")}
              </TableCell>
              <TableCell>{r.method}</TableCell>
              <TableCell>{r.isReversal ? "Сторно" : "Оплата"}</TableCell>
              <TableCell className="text-right">
                {formatKzt(r.amount)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Totals({
  label,
  value,
}: {
  label: string;
  value: string;
}): JSX.Element {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-xl">{value}</CardTitle>
      </CardHeader>
      <CardContent />
    </Card>
  );
}
