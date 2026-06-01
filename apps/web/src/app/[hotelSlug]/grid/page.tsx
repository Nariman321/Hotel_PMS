import type { Metadata } from "next";
import { cookies } from "next/headers";

import { withTenant } from "@hotel-pms/db";
import { todayIsoInTimezone, type Locale } from "@hotel-pms/shared";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { pickLocalizedName } from "../_components/localized-name";
import { BookingGridClient, type GridRowView } from "./booking-grid-client";
import {
  buildColumns,
  buildGridRows,
  isoToUtcMs,
  normalizeGridSpan,
  utcMsToIso,
  type GridReservationInput,
  type GridSpan,
} from "./grid-model";
import {
  RESERVATION_STATUS_ORDER,
  STATUS_BLOCK_CLASS,
  statusLabel,
} from "./status-style";

/**
 * Hotel PMS — Booking_Grid Server Component `/{hotelSlug}/grid` (task
 * 4.6, Req 4.1–4.5, 4.11, 4.12).
 *
 * Грузит Room и пересекающие окно Reservation одного тенанта, строит
 * раскладку через чистую модель (`buildGridRows`) и рендерит статичную
 * шахматку: строки = Room, колонки = Stay_Date, блоки = брони с цветовой
 * кодировкой статусов (Req 4.5). Окно — 7/14/30 дней (Req 4.4), по
 * умолчанию 14 с текущей даты в Asia/Almaty (Req 4.3).
 *
 * Интерактивный слой (выделение пустых ячеек, drag-and-drop,
 * виртуализация, polling) — задачи 4.7–4.9; здесь — серверный рендер
 * данных и доступная разметка-таблица.
 *
 * RBAC: RECEPTIONIST/HOTEL_OWNER (стойка). Чтение — внутри `withTenant`
 * (RLS). `dynamic = "force-dynamic"`: зависит от сессии и текущей даты.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Шахматка",
};

export const dynamic = "force-dynamic";

const MS_PER_DAY = 86_400_000;

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Краткая подпись колонки-даты: «10.06». */
function shortColumnLabel(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}.${m}`;
}

export default async function BookingGridPage({
  searchParams,
}: {
  readonly searchParams?: { readonly span?: string; readonly start?: string };
}): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "RECEPTIONIST")();
  const locale: Locale = parseLocaleCookie(
    cookies().get(LOCALE_COOKIE_NAME)?.value,
  );

  const span: GridSpan = normalizeGridSpan(searchParams?.span);

  // Старт окна: либо валидная дата из query, либо сегодня в TZ тенанта
  // (Req 4.3 фиксирует Asia/Almaty как дефолт; тенантский TZ — суперсет).
  const todayIso = todayIsoInTimezone(tenant.timezone);
  const startIso =
    searchParams?.start && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.start)
      ? searchParams.start
      : todayIso;

  const columns = buildColumns(startIso, span);
  // Окно для запроса: брони, пересекающие [startIso, endExclusive).
  const windowStartMs = isoToUtcMs(startIso);
  const windowEndExclusiveIso = utcMsToIso(windowStartMs + span * MS_PER_DAY);

  const { rooms, reservations } = await withTenant(tenant.id, async (tx) => {
    const roomRecords = await tx.room.findMany({
      where: { tenantId: tenant.id, deletedAt: null },
      orderBy: [{ floor: "asc" }, { number: "asc" }],
      select: {
        id: true,
        number: true,
        housekeepingStatus: true,
        roomType: {
          select: {
            code: true,
            translations: {
              select: { locale: true, name: true, description: true },
            },
          },
        },
      },
    });

    // Брони, пересекающие окно: checkIn < endExclusive И checkOut > start.
    // Отменённые/неявка не блокируют сетку, но показываем все, кроме
    // CANCELLED (визуально шумят); NO_SHOW оставляем для истории.
    const reservationRecords = await tx.reservation.findMany({
      where: {
        tenantId: tenant.id,
        status: { not: "CANCELLED" },
        checkInDate: { lt: new Date(`${windowEndExclusiveIso}T00:00:00.000Z`) },
        checkOutDate: { gt: new Date(`${startIso}T00:00:00.000Z`) },
      },
      select: {
        id: true,
        roomId: true,
        checkInDate: true,
        checkOutDate: true,
        status: true,
        guest: { select: { lastName: true, firstName: true } },
      },
    });

    return { rooms: roomRecords, reservations: reservationRecords };
  });

  const roomIds = rooms.map((r) => r.id);
  const guestNameByResId = new Map<string, string>();
  const resDatesById = new Map<
    string,
    { checkInIso: string; checkOutIso: string }
  >();
  const gridInput: GridReservationInput[] = reservations.map((r) => {
    guestNameByResId.set(r.id, `${r.guest.lastName} ${r.guest.firstName}`);
    resDatesById.set(r.id, {
      checkInIso: isoDate(r.checkInDate),
      checkOutIso: isoDate(r.checkOutDate),
    });
    return {
      id: r.id,
      roomId: r.roomId,
      checkInIso: isoDate(r.checkInDate),
      checkOutIso: isoDate(r.checkOutDate),
      status: r.status,
    };
  });

  const rows = buildGridRows(roomIds, gridInput, startIso, span);

  const roomLabelById = new Map<string, string>();
  const hkByRoomId = new Map<
    string,
    (typeof rooms)[number]["housekeepingStatus"]
  >();
  for (const r of rooms) {
    const typeName = pickLocalizedName(
      r.roomType.translations,
      locale,
      r.roomType.code,
    );
    roomLabelById.set(r.id, `№ ${r.number} · ${typeName}`);
    hkByRoomId.set(r.id, r.housekeepingStatus);
  }

  // Представление строк для клиентского интерактивного слоя (task 4.7).
  const rowViews: GridRowView[] = rows.map((row) => ({
    roomId: row.roomId,
    roomLabel: roomLabelById.get(row.roomId) ?? row.roomId,
    housekeepingStatus: hkByRoomId.get(row.roomId) ?? "CLEAN",
    blocks: row.blocks.map((b) => ({
      id: b.id,
      status: b.status,
      startIndex: b.startIndex,
      span: b.span,
      guestName: guestNameByResId.get(b.id) ?? "",
      checkInIso: resDatesById.get(b.id)?.checkInIso ?? "",
      checkOutIso: resDatesById.get(b.id)?.checkOutIso ?? "",
    })),
  }));

  // Колонки для смены окна.
  const prevStartIso = utcMsToIso(windowStartMs - span * MS_PER_DAY);
  const nextStartIso = windowEndExclusiveIso;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Шахматка</h1>
          <p className="text-sm text-muted-foreground">
            Бронирования с {shortColumnLabel(startIso)} по{" "}
            {shortColumnLabel(columns[columns.length - 1]!)} ({span} дн.)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <GridSpanLinks slug={tenant.slug} start={startIso} current={span} />
        </div>
      </div>

      <div className="flex items-center gap-2 text-sm">
        <GridNavLink
          slug={tenant.slug}
          span={span}
          start={prevStartIso}
          label="← Раньше"
        />
        <GridNavLink
          slug={tenant.slug}
          span={span}
          start={todayIso}
          label="Сегодня"
        />
        <GridNavLink
          slug={tenant.slug}
          span={span}
          start={nextStartIso}
          label="Позже →"
        />
      </div>

      {/* Легенда статусов (Req 4.5) */}
      <ul className="flex flex-wrap gap-2" aria-label="Легенда статусов">
        {RESERVATION_STATUS_ORDER.map((s) => (
          <li
            key={s}
            className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_BLOCK_CLASS[s]}`}
          >
            {statusLabel(s, locale)}
          </li>
        ))}
      </ul>

      {rooms.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Нет номеров для отображения. Добавьте номера в разделе «Номера».
        </p>
      ) : (
        <BookingGridClient
          slug={tenant.slug}
          locale={locale}
          columns={columns}
          rows={rowViews}
          startIso={startIso}
          span={span}
          todayIso={todayIso}
        />
      )}
    </div>
  );
}

/** Ссылки переключения длины окна 7/14/30 (Req 4.4). */
function GridSpanLinks({
  slug,
  start,
  current,
}: {
  slug: string;
  start: string;
  current: GridSpan;
}): JSX.Element {
  return (
    <div className="flex gap-1" role="group" aria-label="Длина окна">
      {[7, 14, 30].map((s) => (
        <a
          key={s}
          href={`/${slug}/grid?span=${s}&start=${start}`}
          aria-current={s === current ? "true" : undefined}
          className={`inline-flex min-h-[36px] items-center rounded-md px-3 py-1 text-sm font-medium ${
            s === current
              ? "bg-primary text-primary-foreground"
              : "border text-muted-foreground hover:bg-accent"
          }`}
        >
          {s} дн.
        </a>
      ))}
    </div>
  );
}

function GridNavLink({
  slug,
  span,
  start,
  label,
}: {
  slug: string;
  span: number;
  start: string;
  label: string;
}): JSX.Element {
  return (
    <a
      href={`/${slug}/grid?span=${span}&start=${start}`}
      className="inline-flex min-h-[36px] items-center rounded-md border px-3 py-1 font-medium text-muted-foreground hover:bg-accent"
    >
      {label}
    </a>
  );
}
