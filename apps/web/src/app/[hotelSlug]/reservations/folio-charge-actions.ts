"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";
import { addKzt, compareKzt } from "@hotel-pms/shared";

import { requireRole } from "@/lib/require-role";
import { withLatency } from "@/lib/observability";
import { resolveTenant } from "@/lib/tenant";

import { recordReservationChange } from "./change-log";
import {
  addChargeSchema,
  fieldErrorsFromZod,
  reverseSchema,
  type FolioErrorKey,
  type FolioFieldErrors,
} from "./folio-validation";

/**
 * Hotel PMS — Server Actions начислений Folio: ad-hoc charge (task 6.6)
 * и reverse charge (task 6.11).
 *
 * Charge с category `LODGING|FOOD_BEVERAGE|OTHER`, сумма 0.01..
 * 999 999 999.99 (Req 9.15). Закрытый Folio (`CLOSED`/`CLOSED_FINAL`) не
 * принимает начислений (Req 9.17) — проверяем состояние ДО вставки
 * (БД-триггер `folio_assert_writable` — defense-in-depth). Сторно
 * начисления — только HOTEL_OWNER, частичное, причина 1..500 (Req 9.20,
 * 9.21, 9.22). ChangeLog `ADD_CHARGE`/`REVERSE_CHARGE` + AuditLog.
 */

export type FolioChargeResult =
  | {
      readonly ok: false;
      readonly fieldErrors: FolioFieldErrors;
      readonly formError?: FolioErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/** Folio-состояния, в которых разрешены новые операции (Req 9.17). */
const WRITABLE_FOLIO_STATES = ["OPEN", "REOPENED"] as const;

// =========================================================================
// addAdHocCharge (task 6.6, Req 9.15, 9.16, 9.17)
// =========================================================================

export async function addAdHocCharge(input: {
  folioId?: unknown;
  title?: unknown;
  category?: unknown;
  amount?: unknown;
  note?: unknown;
}): Promise<FolioChargeResult> {
  return withLatency("add_charge", () => addAdHocChargeImpl(input));
}

async function addAdHocChargeImpl(input: {
  folioId?: unknown;
  title?: unknown;
  category?: unknown;
  amount?: unknown;
  note?: unknown;
}): Promise<FolioChargeResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const parsed = addChargeSchema.safeParse({
    folioId: input.folioId,
    title: input.title,
    category: input.category,
    amount:
      typeof input.amount === "string" ? input.amount.trim() : input.amount,
    note: input.note,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZod(parsed.error);
    if (Object.keys(fieldErrors).length === 0) {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.folioOp.folioNotFound",
      };
    }
    return { ok: false, fieldErrors };
  }
  const data = parsed.data;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const folio = await tx.folio.findFirst({
        where: { id: data.folioId, tenantId: tenant.id },
        select: { id: true, state: true, reservationId: true },
      });
      if (!folio) {
        return {
          ok: false as const,
          formError: "errors.folioOp.folioNotFound" as const,
        };
      }
      // Req 9.17: закрытый Folio не принимает начислений.
      if (!(WRITABLE_FOLIO_STATES as readonly string[]).includes(folio.state)) {
        return {
          ok: false as const,
          formError: "errors.folioOp.folioNotWritable" as const,
        };
      }

      const charge = await tx.charge.create({
        data: {
          tenantId: tenant.id,
          folioId: folio.id,
          category: data.category,
          title: data.title,
          amount: data.amount.toFixed(2),
          occurredAt: new Date(),
          note: data.note ?? null,
          createdBy: session.userId,
        },
        select: { id: true },
      });

      // Req 9.15: ChangeLog ADD_CHARGE.
      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: folio.reservationId,
        userId: session.userId,
        changeType: "ADD_CHARGE",
        payload: {
          chargeId: charge.id,
          category: data.category,
          amount: data.amount.toFixed(2),
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "CHARGE_ADD",
          entityType: "Charge",
          entityId: charge.id,
          outcome: "SUCCESS",
          payload: { folioId: folio.id, amount: data.amount.toFixed(2) },
        },
      });

      return {
        ok: true as const,
        id: charge.id,
        reservationId: folio.reservationId,
      };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }
    revalidatePath(`/${tenant.slug}/reservations/${result.reservationId}`);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[folio:addCharge] failed", err);
    return { ok: false, fieldErrors: {}, formError: "errors.folioOp.unknown" };
  }
}

// =========================================================================
// reverseCharge (task 6.11, Req 9.20, 9.21, 9.22)
// =========================================================================

export async function reverseCharge(input: {
  id?: unknown;
  amount?: unknown;
  reason?: unknown;
}): Promise<FolioChargeResult> {
  const tenant = await resolveTenant();
  // Req 9.21: только HOTEL_OWNER.
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = reverseSchema.safeParse({
    id: input.id,
    amount:
      typeof input.amount === "string" ? input.amount.trim() : input.amount,
    reason: input.reason,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZod(parsed.error);
    if (Object.keys(fieldErrors).length === 0) {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.folioOp.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }
  const data = parsed.data;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const original = await tx.charge.findFirst({
        where: { id: data.id, tenantId: tenant.id },
        select: {
          id: true,
          folioId: true,
          amount: true,
          reverses: { select: { id: true } },
          folio: { select: { reservationId: true } },
        },
      });
      if (!original) {
        return {
          ok: false as const,
          formError: "errors.folioOp.notFound" as const,
        };
      }
      // Сторнировать можно только положительное (не саму сторно-строку).
      if (compareKzt(original.amount, "0") <= 0) {
        return {
          ok: false as const,
          formError: "errors.folioOp.notFound" as const,
        };
      }
      // `reverses` — строка-сторно, ссылающаяся на это начисление.
      if (original.reverses) {
        return {
          ok: false as const,
          formError: "errors.folioOp.alreadyReversed" as const,
        };
      }
      // Req 9.22: сумма сторно ≤ суммы исходного начисления.
      if (compareKzt(data.amount, original.amount) > 0) {
        return {
          ok: false as const,
          formError: "errors.folioOp.reverseExceedsOriginal" as const,
        };
      }

      // Сторно-начисление: отрицательная сумма, ссылка на исходное
      // (reversal.reversedById = original.id через relation `reversedBy`).
      const reversal = await tx.charge.create({
        data: {
          tenantId: tenant.id,
          folioId: original.folioId,
          category: "OTHER",
          title: "Сторно начисления",
          amount: addKzt(0, data.amount).negated().toFixed(2),
          occurredAt: new Date(),
          createdBy: session.userId,
          reverseReason: data.reason,
          reversedById: original.id,
        },
        select: { id: true },
      });

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: original.folio.reservationId,
        userId: session.userId,
        changeType: "REVERSE_CHARGE",
        payload: {
          originalChargeId: original.id,
          reversalChargeId: reversal.id,
          amount: data.amount.toFixed(2),
          reason: data.reason,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "CHARGE_REVERSE",
          entityType: "Charge",
          entityId: original.id,
          outcome: "SUCCESS",
          payload: {
            reversalId: reversal.id,
            amount: data.amount.toFixed(2),
            reason: data.reason,
          },
        },
      });

      return {
        ok: true as const,
        id: reversal.id,
        reservationId: original.folio.reservationId,
      };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }
    revalidatePath(`/${tenant.slug}/reservations/${result.reservationId}`);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[folio:reverseCharge] failed", err);
    return { ok: false, fieldErrors: {}, formError: "errors.folioOp.unknown" };
  }
}
