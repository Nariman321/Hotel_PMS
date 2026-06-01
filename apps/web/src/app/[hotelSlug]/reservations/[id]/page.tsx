import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";

import { withTenant } from "@hotel-pms/db";
import {
  addKzt,
  formatDate,
  formatDateTime,
  formatKzt,
  type Locale,
} from "@hotel-pms/shared";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

import { pickLocalizedName } from "../../_components/localized-name";
import { changeTypeLabel } from "../change-labels";
import { outstandingBalance } from "../folio-balance";
import {
  FolioCard,
  type FolioChargeView,
  type FolioPaymentView,
} from "./folio-card";
import { ReservationActionsBar } from "./reservation-actions-bar";
import {
  statusLabel,
  STATUS_BLOCK_CLASS,
  type ReservationStatus,
} from "../../grid/status-style";

/**
 * Hotel PMS — карточка Reservation `/{hotelSlug}/reservations/[id]`
 * (task 4.10, Req 5.1, 5.12).
 *
 * Server Component: показывает сводку брони (гость, номер, категория,
 * даты, статус, число гостей, примечания, Folio) и историю изменений
 * из `ReservationChangeLog` (Req 5.12), отсортированную по времени DESC.
 * RBAC — RECEPTIONIST/HOTEL_OWNER. Чтение — внутри `withTenant` (RLS):
 * чужой тенант/несуществующий id → `notFound()` (Req 1.2).
 *
 * Время отображается в часовом поясе тенанта (`formatDateTime`).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Бронирование",
};

export const dynamic = "force-dynamic";

export default async function ReservationDetailPage({
  params,
}: {
  readonly params: { readonly hotelSlug: string; readonly id: string };
}): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();
  const locale: Locale = parseLocaleCookie(
    cookies().get(LOCALE_COOKIE_NAME)?.value,
  );
  const tz = tenant.timezone;

  const data = await withTenant(tenant.id, async (tx) => {
    const reservation = await tx.reservation.findFirst({
      where: { id: params.id, tenantId: tenant.id },
      select: {
        id: true,
        status: true,
        checkInDate: true,
        checkOutDate: true,
        guestsCount: true,
        totalAmount: true,
        needsManualPricing: true,
        notes: true,
        createdAt: true,
        checkedInAt: true,
        checkedOutAt: true,
        cancelledAt: true,
        guest: {
          select: {
            id: true,
            lastName: true,
            firstName: true,
            middleName: true,
            phone: true,
            email: true,
          },
        },
        room: {
          select: {
            number: true,
            roomType: {
              select: {
                code: true,
                translations: {
                  select: { locale: true, name: true, description: true },
                },
              },
            },
          },
        },
        folio: {
          select: {
            id: true,
            state: true,
            charges: {
              orderBy: { occurredAt: "asc" },
              select: {
                id: true,
                category: true,
                title: true,
                amount: true,
                occurredAt: true,
                reversedById: true,
                reverses: { select: { id: true } },
              },
            },
            payments: {
              orderBy: { paidAt: "asc" },
              select: {
                id: true,
                method: true,
                amount: true,
                paidAt: true,
                registeredBy: true,
                kaspiReference: true,
                reversedById: true,
                reverses: { select: { id: true } },
              },
            },
          },
        },
      },
    });
    if (!reservation) {
      return null;
    }

    const changeLog = await tx.reservationChangeLog.findMany({
      where: { tenantId: tenant.id, reservationId: params.id },
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      select: { id: true, changeType: true, userId: true, createdAt: true },
    });

    return { reservation, changeLog };
  });

  if (!data) {
    notFound();
  }

  const { reservation: r, changeLog } = data;
  const status = r.status as ReservationStatus;
  const guestFullName = [
    r.guest.lastName,
    r.guest.firstName,
    r.guest.middleName,
  ]
    .filter(Boolean)
    .join(" ");
  const roomTypeName = pickLocalizedName(
    r.room.roomType.translations,
    locale,
    r.room.roomType.code,
  );

  // Folio-представление (task 6.13, Req 9.13, 9.14).
  const folio = r.folio;
  const folioWritable = folio?.state === "OPEN" || folio?.state === "REOPENED";
  const chargeViews: FolioChargeView[] = (folio?.charges ?? []).map((c) => ({
    id: c.id,
    category: c.category,
    title: c.title,
    amount: c.amount.toFixed(2),
    occurredAt: formatDate(c.occurredAt, tz),
    isReversal: c.reversedById !== null,
    reversed: c.reverses !== null,
  }));
  const paymentViews: FolioPaymentView[] = (folio?.payments ?? []).map((p) => ({
    id: p.id,
    method: p.method,
    amount: p.amount.toFixed(2),
    paidAt: formatDateTime(p.paidAt, tz),
    registeredBy: p.registeredBy,
    isReversal: p.reversedById !== null,
    reversed: p.reverses !== null,
    kaspiReference: p.kaspiReference,
  }));
  const outstanding = outstandingBalance(
    (folio?.charges ?? []).map((c) => c.amount),
    (folio?.payments ?? []).map((p) => p.amount),
  ).toFixed(2);
  // Разбивка оплат по методам (Req 9.14): net (с учётом сторно).
  const paymentsByMethod: Record<string, string> = {};
  for (const method of ["CASH", "CARD", "BANK_TRANSFER", "KASPI"]) {
    const sum = addKzt(
      0,
      ...(folio?.payments ?? [])
        .filter((p) => p.method === method)
        .map((p) => p.amount),
    );
    paymentsByMethod[method] = sum.toFixed(2);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              Бронирование
            </h1>
            <span
              className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_BLOCK_CLASS[status] ?? "bg-muted"}`}
            >
              {statusLabel(status, locale)}
            </span>
          </div>
          <p className="font-mono text-xs text-muted-foreground">{r.id}</p>
        </div>
        <Link
          href={`/${tenant.slug}/grid`}
          className="inline-flex min-h-[36px] items-center rounded-md border px-3 py-1 text-sm font-medium text-muted-foreground hover:bg-accent"
        >
          ← К шахматке
        </Link>
      </div>

      <ReservationActionsBar
        reservationId={r.id}
        status={r.status}
        folioState={r.folio?.state ?? null}
        locale={locale}
        canOwnerActions={session.role === "HOTEL_OWNER"}
      />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Детали</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <Row label="Номер">
              № {r.room.number} · {roomTypeName}
            </Row>
            <Row label="Заезд">{formatDate(r.checkInDate, tz)}</Row>
            <Row label="Выезд">{formatDate(r.checkOutDate, tz)}</Row>
            <Row label="Гостей">{r.guestsCount}</Row>
            <Row label="Стоимость">
              {r.needsManualPricing ? (
                <Badge variant="warning">Требует ручного расчёта</Badge>
              ) : (
                `${formatKzt(r.totalAmount.toFixed(2))} ₸`
              )}
            </Row>
            <Row label="Folio">{r.folio?.state ?? "—"}</Row>
            {r.notes ? <Row label="Примечания">{r.notes}</Row> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Гость</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <Row label="ФИО">
              <Link
                href={`/${tenant.slug}/guests`}
                className="text-primary underline-offset-2 hover:underline"
              >
                {guestFullName}
              </Link>
            </Row>
            <Row label="Телефон">{r.guest.phone ?? "—"}</Row>
            <Row label="Email">{r.guest.email ?? "—"}</Row>
          </CardContent>
        </Card>
      </div>

      {folio ? (
        <FolioCard
          reservationId={r.id}
          folioId={folio.id}
          folioState={folio.state}
          writable={folioWritable}
          canOwnerActions={session.role === "HOTEL_OWNER"}
          locale={locale}
          charges={chargeViews}
          payments={paymentViews}
          outstanding={outstanding}
          paymentsByMethod={paymentsByMethod}
        />
      ) : null}

      <section
        aria-labelledby="history-heading"
        className="flex flex-col gap-3"
      >
        <h2
          id="history-heading"
          className="text-lg font-semibold tracking-tight"
        >
          История изменений
        </h2>
        {changeLog.length === 0 ? (
          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            Нет записей в журнале изменений.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Когда</TableHead>
                <TableHead>Событие</TableHead>
                <TableHead>Пользователь</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changeLog.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                    {formatDateTime(c.createdAt, tz)}
                  </TableCell>
                  <TableCell className="font-medium">
                    {changeTypeLabel(c.changeType, locale)}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {c.userId ?? "SYSTEM"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </div>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}
