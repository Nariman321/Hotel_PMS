"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";
import { addKzt, compareKzt, subKzt } from "@hotel-pms/shared";

import { requireRole } from "@/lib/require-role";
import { withLatency } from "@/lib/observability";
import { resolveTenant } from "@/lib/tenant";

import { recordReservationChange } from "./change-log";
import {
  fieldErrorsFromZod,
  registerPaymentSchema,
  reverseSchema,
  type FolioErrorKey,
  type FolioFieldErrors,
} from "./folio-validation";

/**
 * Hotel PMS — Server Actions оплат Folio: registerPayment (tasks 6.7,
 * 6.8, 6.9) и reversePayment (task 6.10).
 *
 * registerPayment (Req 9.3, 9.4, 9.8, 9.10, 9.11, 9.12): метод из enum,
 * сумма 0.01..999 999 999.99, kaspiReference ≤64 (для KASPI). Контроль:
 * сумма всех оплат (с учётом сторно) не должна превышать сумму всех
 * начислений (Req 9.11) — иначе отказ с указанием максимума.
 *
 * reversePayment (Req 9.7, 9.18, 9.19): только HOTEL_OWNER, частичное
 * сторно, сумма 0.01..исходная, причина 1..500, ссылка на payment_id.
 * Физическое удаление оплат запрещено (Req 9.6) — только сторно.
 *
 * Все суммы — KZT-хелперы (банковское округление). ChangeLog
 * `REVERSE_PAYMENT` + AuditLog в той же транзакции.
 */

export type FolioPaymentResult =
  | {
      readonly ok: false;
      readonly fieldErrors: FolioFieldErrors;
      readonly formError?: FolioErrorKey;
      /** Максимально допустимая сумма оплаты (Req 9.11) — для UI. */
      readonly maxAmount?: string;
    }
  | { readonly ok: true; readonly id: string };

const WRITABLE_FOLIO_STATES = ["OPEN", "REOPENED"] as const;

// =========================================================================
// registerPayment (tasks 6.7, 6.8, 6.9)
// =========================================================================

export async function registerPayment(input: {
  folioId?: unknown;
  method?: unknown;
  amount?: unknown;
  kaspiReference?: unknown;
}): Promise<FolioPaymentResult> {
  return withLatency("register_payment", () => registerPaymentImpl(input));
}

async function registerPaymentImpl(input: {
  folioId?: unknown;
  method?: unknown;
  amount?: unknown;
  kaspiReference?: unknown;
}): Promise<FolioPaymentResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const parsed = registerPaymentSchema.safeParse({
    folioId: input.folioId,
    method: input.method,
    amount:
      typeof input.amount === "string" ? input.amount.trim() : input.amount,
    kaspiReference: input.kaspiReference,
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
        select: {
          id: true,
          state: true,
          reservationId: true,
          charges: { select: { amount: true } },
          payments: { select: { amount: true } },
        },
      });
      if (!folio) {
        return {
          ok: false as const,
          formError: "errors.folioOp.folioNotFound" as const,
        };
      }
      if (!(WRITABLE_FOLIO_STATES as readonly string[]).includes(folio.state)) {
        return {
          ok: false as const,
          formError: "errors.folioOp.folioNotWritable" as const,
        };
      }

      // Req 9.11: сумма оплат (с учётом сторно) ≤ сумме начислений.
      // Максимально допустимая новая оплата = charges − payments.
      const totalCharges = addKzt(0, ...folio.charges.map((c) => c.amount));
      const totalPayments = addKzt(0, ...folio.payments.map((p) => p.amount));
      const maxAllowed = subKzt(totalCharges, totalPayments);
      if (compareKzt(data.amount, maxAllowed) > 0) {
        return {
          ok: false as const,
          formError: "errors.folioOp.paymentExceedsCharges" as const,
          maxAmount: maxAllowed.toFixed(2),
        };
      }

      const payment = await tx.payment.create({
        data: {
          tenantId: tenant.id,
          folioId: folio.id,
          method: data.method,
          amount: data.amount.toFixed(2),
          paidAt: new Date(),
          registeredBy: session.userId,
          // Req 9.8: kaspiReference только для KASPI; для прочих методов
          // игнорируем введённое значение.
          kaspiReference:
            data.method === "KASPI" ? (data.kaspiReference ?? null) : null,
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "PAYMENT_REGISTER",
          entityType: "Payment",
          entityId: payment.id,
          outcome: "SUCCESS",
          payload: {
            folioId: folio.id,
            method: data.method,
            amount: data.amount.toFixed(2),
          },
        },
      });

      return {
        ok: true as const,
        id: payment.id,
        reservationId: folio.reservationId,
      };
    });

    if (!result.ok) {
      return {
        ok: false,
        fieldErrors: {},
        formError: result.formError,
        ...(result.maxAmount ? { maxAmount: result.maxAmount } : {}),
      };
    }
    revalidatePath(`/${tenant.slug}/reservations/${result.reservationId}`);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[folio:registerPayment] failed", err);
    return { ok: false, fieldErrors: {}, formError: "errors.folioOp.unknown" };
  }
}

// =========================================================================
// reversePayment (task 6.10, Req 9.7, 9.18, 9.19)
// =========================================================================

export async function reversePayment(input: {
  id?: unknown;
  amount?: unknown;
  reason?: unknown;
}): Promise<FolioPaymentResult> {
  const tenant = await resolveTenant();
  // Req 9.18: только HOTEL_OWNER.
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
      const original = await tx.payment.findFirst({
        where: { id: data.id, tenantId: tenant.id },
        select: {
          id: true,
          folioId: true,
          method: true,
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
      // Сторнировать можно только положительную оплату (не сторно-строку).
      if (compareKzt(original.amount, "0") <= 0) {
        return {
          ok: false as const,
          formError: "errors.folioOp.notFound" as const,
        };
      }
      if (original.reverses) {
        return {
          ok: false as const,
          formError: "errors.folioOp.alreadyReversed" as const,
        };
      }
      // Req 9.19: сумма сторно ≤ суммы исходной оплаты.
      if (compareKzt(data.amount, original.amount) > 0) {
        return {
          ok: false as const,
          formError: "errors.folioOp.reverseExceedsOriginal" as const,
        };
      }

      const reversal = await tx.payment.create({
        data: {
          tenantId: tenant.id,
          folioId: original.folioId,
          method: original.method,
          amount: addKzt(0, data.amount).negated().toFixed(2),
          paidAt: new Date(),
          registeredBy: session.userId,
          reverseReason: data.reason,
          reversedById: original.id,
        },
        select: { id: true },
      });

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: original.folio.reservationId,
        userId: session.userId,
        changeType: "REVERSE_PAYMENT",
        payload: {
          originalPaymentId: original.id,
          reversalPaymentId: reversal.id,
          amount: data.amount.toFixed(2),
          reason: data.reason,
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "PAYMENT_REVERSE",
          entityType: "Payment",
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
    console.error("[folio:reversePayment] failed", err);
    return { ok: false, fieldErrors: {}, formError: "errors.folioOp.unknown" };
  }
}
