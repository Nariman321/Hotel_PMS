"use server";

import { revalidatePath } from "next/cache";

import {
  anonymizeGuestInTx,
  exportGuestPiiInTx,
  withTenant,
  writeAudit,
  type GuestPiiExport,
} from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

/**
 * Hotel PMS — Server Actions PII гостя (tasks 15.1, 15.2; Req 21.2, 21.3,
 * 21.4, 21.5, 21.8). Только HOTEL_OWNER (Req 21.4). Аудит `PII_EXPORT` /
 * `PII_ANONYMIZE` в той же транзакции (Req 21.5). Операции идут через
 * `withTenant` (RLS).
 */

export type ExportGuestPiiResult =
  | { readonly ok: true; readonly data: GuestPiiExport; readonly json: string }
  | { readonly ok: false; readonly error: "not_found" | "unknown" };

/**
 * Экспорт PII гостя в JSON (Req 21.2). Возвращает структуру и сериализо-
 * ванный JSON UTF-8 для скачивания на клиенте.
 */
export async function exportGuestPiiAction(
  guestId: string,
): Promise<ExportGuestPiiResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  if (typeof guestId !== "string" || guestId.length === 0) {
    return { ok: false, error: "not_found" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const data = await exportGuestPiiInTx(tx, tenant.id, guestId);
      if (!data) {
        return { ok: false as const, error: "not_found" as const };
      }
      // Req 21.5: аудит PII_EXPORT (в той же транзакции).
      await writeAudit(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        eventType: "PII_EXPORT",
        entityType: "Guest",
        entityId: guestId,
        outcome: "SUCCESS",
        payload: { reservationCount: data.reservations.length },
      });
      return { ok: true as const, data };
    });

    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    return {
      ok: true,
      data: result.data,
      json: JSON.stringify(result.data, null, 2),
    };
  } catch (err) {
    console.error("[guest:pii:export] failed", err);
    return { ok: false, error: "unknown" };
  }
}

export type AnonymizeGuestActionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: "not_found" | "already_anonymized" | "unknown";
    };

/**
 * Анонимизация гостя по запросу (Req 21.3, 21.8). Плейсхолдеры +
 * обнуление email/phone; ссылки Reservation сохраняются. Аудит
 * `PII_ANONYMIZE` (Req 21.5) в той же транзакции.
 */
export async function anonymizeGuestAction(
  guestId: string,
): Promise<AnonymizeGuestActionResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  if (typeof guestId !== "string" || guestId.length === 0) {
    return { ok: false, error: "not_found" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const r = await anonymizeGuestInTx(tx, tenant.id, guestId);
      if (!r.ok) {
        return r;
      }
      await writeAudit(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        eventType: "PII_ANONYMIZE",
        entityType: "Guest",
        entityId: guestId,
        outcome: "SUCCESS",
        payload: {},
      });
      return { ok: true as const };
    });

    if (!result.ok) {
      return { ok: false, error: result.reason };
    }
    revalidatePath(`/${tenant.slug}/guests`);
    return { ok: true };
  } catch (err) {
    console.error("[guest:pii:anonymize] failed", err);
    return { ok: false, error: "unknown" };
  }
}
