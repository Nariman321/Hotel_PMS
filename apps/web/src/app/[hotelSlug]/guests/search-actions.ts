"use server";

import { withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  buildGuestSearchArgs,
  pageCountFor,
  parseGuestSearchInput,
  type GuestSearchErrorKey,
  type RawGuestSearchInput,
} from "./search-validation";

/**
 * Hotel PMS — Server Action поиска Guest (task 3.5).
 *
 * Покрываемые требования:
 *   - Req 7.2 — выбор существующего Guest текущего тенанта по ФИО или
 *               номеру телефона (для последующего создания Reservation).
 *   - Req 7.3 — поиск ограничен текущим тенантом. Двойная защита:
 *               (1) RLS-роль `app_user` + `SET LOCAL app.current_tenant_id`
 *               внутри `withTenant`; (2) явный `tenantId` в Prisma-where
 *               (`buildGuestSearchArgs`). Поиск по соседнему тенанту
 *               возвращает пусто — это и есть acceptance task 3.5.
 *
 * Авторизация. Как и create/update (task 3.4), доступ только у
 * `HOTEL_OWNER` и `RECEPTIONIST` (Req 7.8, 2.6). `HOUSEKEEPER` не видит
 * Guest (Req 2.8), `SUPER_ADMIN` не оператор PII конкретного тенанта.
 * `requireRole(...)()` бросает ДО любого Prisma-запроса (Req 1.4, 2.11).
 *
 * Это операция ЧТЕНИЯ: AuditLog не пишется (нет мутации), `revalidatePath`
 * не вызывается. Идемпотентность/`Idempotency-Key` не нужны.
 *
 * PII в выдаче. Возвращаем только поля, необходимые, чтобы выбрать
 * гостя в форме брони: id, ФИО, phone, email, dateOfBirth. `documentType`/
 * `documentNumber` НЕ отдаём в результаты поиска — они не нужны для
 * выбора и являются более чувствительной PII (минимизация данных,
 * Req 19/21). Полная карточка доступна на странице редактирования.
 */

/** Одна строка результата поиска — минимально необходимый набор полей. */
export interface GuestSearchResult {
  readonly id: string;
  readonly lastName: string;
  readonly firstName: string;
  readonly middleName: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  /** ISO `YYYY-MM-DD` или null (хранится как `@db.Date`). */
  readonly dateOfBirth: string | null;
}

/** Дискриминированный результат Server Action поиска. */
export type GuestSearchActionState =
  | {
      readonly ok: true;
      readonly items: readonly GuestSearchResult[];
      readonly total: number;
      readonly page: number;
      readonly pageSize: number;
      readonly pageCount: number;
    }
  | { readonly ok: false; readonly error: GuestSearchErrorKey };

export async function searchGuestsAction(
  raw: RawGuestSearchInput,
): Promise<GuestSearchActionState> {
  // RBAC + резолв тенанта ДО Prisma (Req 7.8, 1.4, 2.11).
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const parsed = parseGuestSearchInput(raw);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const { query, page, pageSize } = parsed.value;
  const args = buildGuestSearchArgs({
    tenantId: tenant.id,
    query,
    page,
    pageSize,
  });

  try {
    const { items, total } = await withTenant(tenant.id, async (tx) => {
      // count + page в одной tenant-scoped транзакции: согласованный
      // снимок (Req 7.3 — RLS активен на обоих запросах).
      const [rows, count] = await Promise.all([
        tx.guest.findMany({
          where: args.where,
          orderBy: args.orderBy,
          skip: args.skip,
          take: args.take,
          select: {
            id: true,
            lastName: true,
            firstName: true,
            middleName: true,
            phone: true,
            email: true,
            dateOfBirth: true,
          },
        }),
        tx.guest.count({ where: args.where }),
      ]);
      return { items: rows, total: count };
    });

    return {
      ok: true,
      items: items.map((g) => ({
        id: g.id,
        lastName: g.lastName,
        firstName: g.firstName,
        middleName: g.middleName,
        phone: g.phone,
        email: g.email,
        dateOfBirth: g.dateOfBirth
          ? g.dateOfBirth.toISOString().slice(0, 10)
          : null,
      })),
      total,
      page,
      pageSize,
      pageCount: pageCountFor(total, pageSize),
    };
  } catch (err) {
    console.error("[guest:search] failed", err);
    return { ok: false, error: "errors.guestSearch.unknown" };
  }
}
