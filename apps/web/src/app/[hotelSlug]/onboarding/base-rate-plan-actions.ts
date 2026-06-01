"use server";

import { revalidatePath } from "next/cache";

import { prisma, withTenant } from "@hotel-pms/db";
import { todayIsoInTimezone } from "@hotel-pms/shared";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { setSetupFlag } from "./setup-progress";
import {
  baseRatePlanSchema,
  deriveValidToIso,
  fieldErrorsFromZod,
  isStartNotAfterToday,
  isoDateToUtcDate,
  rawBaseRatePlanFromFormData,
  type BaseRatePlanErrorKey,
  type BaseRatePlanFieldErrors,
} from "./base-rate-plan-validation";

/**
 * Hotel PMS — Server Actions шага BASE_RATE_PLAN Onboarding_Wizard
 * (task 9.5, Req 18.12, 8.1, 13.3, 13.4, 18.14, 18.18).
 *
 * `createBaseRatePlanAction` создаёт базовый Rate_Plan фиксированной
 * длины 365 дней (validTo = validFrom + 364) с фиксированной ценой за
 * ночь (Req 18.12). Дата начала проверяется «не позднее сегодня» в TZ
 * тенанта (Req 18.12). Создание + аудит `RATE_PLAN_CREATE` — в одной
 * транзакции под RLS.
 *
 * `completeBaseRatePlanStepAction` завершает шаг при наличии ≥1 активного
 * Rate_Plan и ставит `setupBaseRatePlan = true` + аудит Setup_Progress
 * (Req 18.14, 18.18).
 */

export type CreateBaseRatePlanActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: BaseRatePlanFieldErrors;
      readonly formError?: BaseRatePlanErrorKey;
    }
  | { readonly ok: true; readonly id: string };

export async function createBaseRatePlanAction(
  _prev: CreateBaseRatePlanActionState,
  formData: FormData,
): Promise<CreateBaseRatePlanActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = baseRatePlanSchema.safeParse(
    rawBaseRatePlanFromFormData(formData),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const input = parsed.data;

  // Req 18.12: дата начала ≤ сегодня в TZ тенанта.
  const todayIso = todayIsoInTimezone(tenant.timezone);
  if (!isStartNotAfterToday(input.validFrom, todayIso)) {
    return {
      ok: false,
      fieldErrors: { validFrom: "errors.onboarding.ratePlan.startInFuture" },
    };
  }

  const validToIso = deriveValidToIso(input.validFrom);
  const validFromDate = isoDateToUtcDate(input.validFrom);
  const validToDate = isoDateToUtcDate(validToIso);

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const roomType = await tx.roomType.findFirst({
        where: { id: input.roomTypeId, tenantId: tenant.id, deletedAt: null },
        select: { id: true },
      });
      if (!roomType) {
        return {
          ok: false as const,
          fieldErrors: {
            roomTypeId: "errors.onboarding.ratePlan.roomTypeNotFound",
          } as BaseRatePlanFieldErrors,
        };
      }

      const ratePlan = await tx.ratePlan.create({
        data: {
          tenantId: tenant.id,
          roomTypeId: input.roomTypeId,
          name: input.name,
          validFrom: validFromDate,
          validTo: validToDate,
          pricePerNight: input.pricePerNight.toFixed(2),
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RATE_PLAN_CREATE",
          entityType: "RatePlan",
          entityId: ratePlan.id,
          outcome: "SUCCESS",
          payload: {
            via: "onboarding",
            name: input.name,
            roomTypeId: input.roomTypeId,
            validFrom: input.validFrom,
            validTo: validToIso,
            pricePerNight: input.pricePerNight.toFixed(2),
          },
        },
      });

      return { ok: true as const, id: ratePlan.id };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: result.fieldErrors };
    }

    revalidatePath(`/${tenant.slug}/onboarding`);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[onboarding:base-rate-plan:create] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.ratePlan.unknown",
    };
  }
}

/** Результат завершения шага BASE_RATE_PLAN. */
export type CompleteBaseRatePlanStepResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly formError: BaseRatePlanErrorKey };

export async function completeBaseRatePlanStepAction(): Promise<CompleteBaseRatePlanStepResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  try {
    const count = await withTenant(tenant.id, async (tx) =>
      tx.ratePlan.count({ where: { tenantId: tenant.id, deletedAt: null } }),
    );
    if (count < 1) {
      return {
        ok: false,
        formError: "errors.onboarding.ratePlan.needAtLeastOne",
      };
    }

    await prisma.$transaction(async (tx) => {
      await setSetupFlag(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        step: "BASE_RATE_PLAN",
        value: true,
      });
    });

    revalidatePath(`/${tenant.slug}`, "layout");
    return { ok: true };
  } catch (err) {
    console.error("[onboarding:base-rate-plan:complete] failed", err);
    return { ok: false, formError: "errors.onboarding.ratePlan.unknown" };
  }
}
