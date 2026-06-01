import { NextResponse, type NextRequest } from "next/server";

import { prisma, withTenant } from "@hotel-pms/db";

import { auth } from "@/auth";
import { withLatency } from "@/lib/observability";
import { authorize, isAccessDeniedError } from "@/lib/rbac";
import {
  computeGridSignature,
  type GridSignatureReservation,
  type GridSignatureRoom,
} from "@/app/[hotelSlug]/grid/grid-signature";
import { normalizeGridSpan } from "@/app/[hotelSlug]/grid/grid-model";

/**
 * Hotel PMS — long-polling endpoint Booking_Grid `/api/grid` (task 4.9,
 * Req 4.10, 10.7, 17.21).
 *
 * Клиент опрашивает этот эндпоинт раз в ~5 секунд, передавая
 * `If-None-Match` с последним известным ETag. Сервер считает сигнатуру
 * текущего состояния видимого окна (брони + housekeeping-статусы) и:
 *   - если совпала с `If-None-Match` → `304 Not Modified` (тело пустое);
 *   - иначе → `200` с `{ etag }` и заголовком `ETag`.
 * Клиент при смене ETag перезагружает данные сетки (Req 4.10) — это
 * покрывает и распространение изменений Housekeeping_Status за ≤5 с
 * (Req 10.7) и обновления от Booking_Engine (Req 17.21).
 *
 * Авторизация. `/api/*` middleware пропускает как публичный путь и НЕ
 * выставляет `x-tenant-slug`, поэтому здесь сами: читаем сессию через
 * `auth()`, резолвим тенант по `?slug=` из query, проверяем роль +
 * принадлежность тенанту через `authorize()` (RECEPTIONIST/HOTEL_OWNER).
 * Данные читаем внутри `withTenant` (RLS).
 *
 * `dynamic`/no-store: ответ зависит от текущего состояния БД и сессии,
 * кэшировать его нельзя.
 */
export const dynamic = "force-dynamic";

const MS_PER_DAY = 86_400_000;
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

function utcMsToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const url = request.nextUrl;
  const slug = url.searchParams.get("slug") ?? "";
  const spanParam = url.searchParams.get("span");
  const startParam = url.searchParams.get("start");

  if (!SLUG_REGEX.test(slug)) {
    return NextResponse.json({ error: "invalid_slug" }, { status: 400 });
  }

  // Резолвим тенант по slug (Tenant — глобальная таблица).
  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: { id: true, timezone: true },
  });
  if (!tenant) {
    // Не раскрываем существование тенантов (Req 1.2) — 404 без деталей.
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  // Аутентификация + RBAC + cross-tenant. Любой отказ → 401/403.
  try {
    const session = await auth();
    authorize(
      session?.user
        ? { role: session.user.role, tenantId: session.user.tenantId }
        : null,
      { allowedRoles: ["HOTEL_OWNER", "RECEPTIONIST"], tenantId: tenant.id },
    );
  } catch (err) {
    if (isAccessDeniedError(err)) {
      return NextResponse.json({ error: err.code }, { status: err.httpStatus });
    }
    throw err;
  }

  const span = normalizeGridSpan(spanParam);
  const startIso =
    startParam && ISO_DATE_REGEX.test(startParam)
      ? startParam
      : isoDate(new Date());
  const windowStartMs = isoToUtcMs(startIso);
  const windowEndExclusiveIso = utcMsToIso(windowStartMs + span * MS_PER_DAY);

  const { reservations, rooms } = await withLatency("booking_grid", () =>
    withTenant(tenant.id, async (tx) => {
      const reservationRecords = await tx.reservation.findMany({
        where: {
          tenantId: tenant.id,
          status: { not: "CANCELLED" },
          checkInDate: {
            lt: new Date(`${windowEndExclusiveIso}T00:00:00.000Z`),
          },
          checkOutDate: { gt: new Date(`${startIso}T00:00:00.000Z`) },
        },
        select: {
          id: true,
          roomId: true,
          status: true,
          checkInDate: true,
          checkOutDate: true,
        },
      });
      const roomRecords = await tx.room.findMany({
        where: { tenantId: tenant.id, deletedAt: null },
        select: { id: true, housekeepingStatus: true },
      });
      return { reservations: reservationRecords, rooms: roomRecords };
    }),
  );

  const sigReservations: GridSignatureReservation[] = reservations.map((r) => ({
    id: r.id,
    roomId: r.roomId,
    status: r.status,
    checkInIso: isoDate(r.checkInDate),
    checkOutIso: isoDate(r.checkOutDate),
  }));
  const sigRooms: GridSignatureRoom[] = rooms.map((r) => ({
    id: r.id,
    housekeepingStatus: r.housekeepingStatus,
  }));

  const signature = computeGridSignature({
    startIso,
    span,
    reservations: sigReservations,
    rooms: sigRooms,
  });
  const etag = `"${signature}"`;

  // Сопоставляем с If-None-Match (Req 4.10): без изменений → 304.
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": "no-store" },
    });
  }

  return NextResponse.json(
    { etag: signature, count: reservations.length },
    { status: 200, headers: { ETag: etag, "Cache-Control": "no-store" } },
  );
}
