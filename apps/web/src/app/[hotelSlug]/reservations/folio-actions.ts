"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { recordReservationChange } from "./change-log";
import { isSettled } from "./folio-balance";
import { type ReservationErrorKey } from "./validation";

/**
 * Hotel PMS — Server Actions реоткрытия/повторного закрытия Folio
 * (tasks 5.5, 5.6; Req 6.10–6.15).
 *
 * `reopenFolio` (Req 6.10–6.13): только HOTEL_OWNER, для брони
 * `CHECKED_OUT`, в окне 24 часа от `checkedOutAt`, с обязательной
 * причиной 1–500 символов. Переводит Folio `CLOSED` → `REOPENED`,
 * пишет ChangeLog `REOPEN_FOLIO` + AuditLog.
 *
 * `closeFolioAgain` (Req 6.14, 6.15): только HOTEL_OWNER, для Folio в
 * состоянии `REOPENED`, при нулевом непогашенном остатке возвращает
 * его в закрытое состояние (`CLOSED_FINAL`). При ненулевом остатке —
 * отказ с указанием на баланс.
 */

export type FolioActionResult =
  | { readonly ok: true; readonly reservationId: string }
  | { readonly ok: false; readonly formError: ReservationErrorKey };

const REOPEN_WINDOW_MS = 24 * 60 * 60 * 1000;
const REOPEN_REASON_MIN = 1;
const REOPEN_REASON_MAX = 500;

// =========================================================================
// reopenFolio (task 5.5, Req 6.10–6.13)
// =========================================================================

export async function reopenFolio(
  reservationId: string,
  reason: string,
): Promise<FolioActionResult> {
  const tenant = await resolveTenant();
  // Req 6.12: только HOTEL_OWNER.
  const session = await requireRole("HOTEL_OWNER")();

  if (typeof reservationId !== "string" || reservationId.length === 0) {
    return { ok: false, formError: "errors.reservation.notFound" };
  }
  // Req 6.13: причина 1..500 символов.
  const trimmedReason = typeof reason === "string" ? reason.trim() : "";
  if (
    trimmedReason.length < REOPEN_REASON_MIN ||
    trimmedReason.length > REOPEN_REASON_MAX
  ) {
    return { ok: false, formError: "errors.folio.reopenReasonInvalid" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const reservation = await tx.reservation.findFirst({
        where: { id: reservationId, tenantId: tenant.id },
        select: {
          id: true,
          status: true,
          checkedOutAt: true,
          folio: { select: { id: true, state: true } },
        },
      });
      if (!reservation || !reservation.folio) {
        return {
          ok: false as const,
          formError: "errors.reservation.notFound" as const,
        };
      }
      // Req 6.10: только CHECKED_OUT.
      if (reservation.status !== "CHECKED_OUT" || !reservation.checkedOutAt) {
        return {
          ok: false as const,
          formError: "errors.folio.notCheckedOut" as const,
        };
      }
      // Req 6.11: окно 24 часа от фактического выселения.
      if (Date.now() - reservation.checkedOutAt.getTime() > REOPEN_WINDOW_MS) {
        return {
          ok: false as const,
          formError: "errors.folio.reopenWindowExpired" as const,
        };
      }

      await tx.folio.update({
        where: { id: reservation.folio.id },
        data: {
          state: "REOPENED",
          reopenedAt: new Date(),
          reopenedBy: session.userId,
          reopenReason: trimmedReason,
        },
      });

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId,
        userId: session.userId,
        changeType: "REOPEN_FOLIO",
        payload: { reason: trimmedReason },
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "FOLIO_REOPEN",
          entityType: "Folio",
          entityId: reservation.folio.id,
          outcome: "SUCCESS",
          payload: { reservationId, reason: trimmedReason },
        },
      });

      return { ok: true as const, reservationId };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/reservations/${reservationId}`);
    }
    return result;
  } catch (err) {
    console.error("[folio:reopen] failed", err);
    return { ok: false, formError: "errors.reservation.unknown" };
  }
}

// =========================================================================
// closeFolioAgain (task 5.6, Req 6.14, 6.15)
// =========================================================================

export async function closeFolioAgain(
  reservationId: string,
): Promise<FolioActionResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  if (typeof reservationId !== "string" || reservationId.length === 0) {
    return { ok: false, formError: "errors.reservation.notFound" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const reservation = await tx.reservation.findFirst({
        where: { id: reservationId, tenantId: tenant.id },
        select: {
          id: true,
          folio: {
            select: {
              id: true,
              state: true,
              charges: { select: { amount: true } },
              payments: { select: { amount: true } },
            },
          },
        },
      });
      if (!reservation || !reservation.folio) {
        return {
          ok: false as const,
          formError: "errors.reservation.notFound" as const,
        };
      }
      // Req 6.14: только REOPENED.
      if (reservation.folio.state !== "REOPENED") {
        return {
          ok: false as const,
          formError: "errors.folio.notReopened" as const,
        };
      }
      // Req 6.15: нулевой остаток.
      const charges = reservation.folio.charges.map((c) => c.amount);
      const payments = reservation.folio.payments.map((p) => p.amount);
      if (!isSettled(charges, payments)) {
        return {
          ok: false as const,
          formError: "errors.folio.closeOutstandingBalance" as const,
        };
      }

      await tx.folio.update({
        where: { id: reservation.folio.id },
        data: {
          state: "CLOSED_FINAL",
          closedAt: new Date(),
          closedBy: session.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "FOLIO_CLOSE_FINAL",
          entityType: "Folio",
          entityId: reservation.folio.id,
          outcome: "SUCCESS",
          payload: { reservationId },
        },
      });

      return { ok: true as const, reservationId };
    });

    if (result.ok) {
      revalidatePath(`/${tenant.slug}/reservations/${reservationId}`);
    }
    return result;
  } catch (err) {
    console.error("[folio:closeAgain] failed", err);
    return { ok: false, formError: "errors.reservation.unknown" };
  }
}
