"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";

import {
  assignPlanSchema,
  createSubscriptionPlanSchema,
  fieldErrorsFromZod,
  rawSubscriptionPlanFromFormData,
  shapeSubscriptionPlanInput,
  updateSubscriptionPlanSchema,
  type AssignPlanFieldErrors,
  type SubscriptionPlanErrorKey,
  type SubscriptionPlanFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Actions для Subscription_Plan (task 3.7).
 *
 * Покрываемые требования:
 *   - Req 11.4 — CRUD атрибутов плана (name 2..60, userLimit/roomLimit
 *                1..10000, monthlyPriceKzt 0..9 999 999).
 *   - Req 11.6 — SUPER_ADMIN назначает план тенанту; новые лимиты
 *                применяются немедленно (через `Tenant.subscriptionPlanId`)
 *                и изменение фиксируется в AuditLog.
 *
 * Авторизация. Все экшены защищены `requireRole("SUPER_ADMIN").global()`:
 *   - `.global()` — проверка ТОЛЬКО роли, без резолва тенанта из URL
 *     (роут `/admin/*` не привязан к конкретному отелю, design.md §file
 *     tree). Любой другой роли (включая HOTEL_OWNER) бросается
 *     `ForbiddenError` ДО любого Prisma-запроса (Req 2.11, 2.5) —
 *     это и есть acceptance task 3.7 «HOTEL_OWNER не может».
 *
 * Хранилище. `SubscriptionPlan` и `Tenant` — ГЛОБАЛЬНЫЕ таблицы (RLS
 * выключена, design.md §4.4), поэтому используем глобальный `prisma`
 * напрямую, БЕЗ `withTenant`. Это корректно: данные не tenant-scoped,
 * а доступ ограничен ролью SUPER_ADMIN на уровне приложения.
 *
 * Audit. SUPER_ADMIN-операции — глобальные события: `tenantId = null`
 * для CRUD самого плана (план не принадлежит тенанту). Для assign
 * пишем `tenantId = <целевой тенант>` (Req 11.6: изменение плана
 * конкретного тенанта; запись должна быть видна в его аудите).
 * `userId` — id текущего SUPER_ADMIN из сессии.
 */

/** Дискриминированный результат формы плана (create/update) для `useFormState`. */
export type SubscriptionPlanActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: SubscriptionPlanFieldErrors;
      readonly formError?: SubscriptionPlanErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/** Результат assign-операции. */
export type AssignPlanActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: AssignPlanFieldErrors;
      readonly formError?: SubscriptionPlanErrorKey;
    }
  | { readonly ok: true; readonly tenantId: string };

const ADMIN_SUBSCRIPTIONS_PATH = "/admin/subscriptions";
const ADMIN_TENANTS_PATH = "/admin/tenants";

// =========================================================================
// createSubscriptionPlanAction
// =========================================================================

export async function createSubscriptionPlanAction(
  _prev: SubscriptionPlanActionState,
  formData: FormData,
): Promise<SubscriptionPlanActionState> {
  const session = await requireRole("SUPER_ADMIN").global();

  const raw = rawSubscriptionPlanFromFormData(formData);
  const parsed = createSubscriptionPlanSchema.safeParse(
    shapeSubscriptionPlanInput(raw),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const input = parsed.data;

  try {
    const created = await prisma.$transaction(async (tx) => {
      const plan = await tx.subscriptionPlan.create({
        data: {
          name: input.name,
          userLimit: input.userLimit,
          roomLimit: input.roomLimit,
          monthlyPriceKzt: input.monthlyPriceKzt,
          isActive: input.isActive,
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId: null,
          userId: session.userId,
          eventType: "SUBSCRIPTION_PLAN_CREATE",
          entityType: "SubscriptionPlan",
          entityId: plan.id,
          outcome: "SUCCESS",
          payload: {
            name: input.name,
            userLimit: input.userLimit,
            roomLimit: input.roomLimit,
            monthlyPriceKzt: input.monthlyPriceKzt,
            isActive: input.isActive,
          },
        },
      });

      return plan;
    });

    revalidatePath(ADMIN_SUBSCRIPTIONS_PATH);
    return { ok: true, id: created.id };
  } catch (err) {
    console.error("[subscription-plan:create] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.subscriptionPlan.unknown",
    };
  }
}

// =========================================================================
// updateSubscriptionPlanAction
// =========================================================================

export async function updateSubscriptionPlanAction(
  _prev: SubscriptionPlanActionState,
  formData: FormData,
): Promise<SubscriptionPlanActionState> {
  const session = await requireRole("SUPER_ADMIN").global();

  const raw = rawSubscriptionPlanFromFormData(formData);
  const parsed = updateSubscriptionPlanSchema.safeParse({
    ...shapeSubscriptionPlanInput(raw),
    id: typeof raw.id === "string" ? raw.id : undefined,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZod(parsed.error);
    if (Object.keys(fieldErrors).length === 0) {
      return {
        ok: false,
        fieldErrors,
        formError: "errors.subscriptionPlan.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }

  const input = parsed.data;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.subscriptionPlan.findUnique({
        where: { id: input.id },
        select: {
          id: true,
          name: true,
          userLimit: true,
          roomLimit: true,
          monthlyPriceKzt: true,
          isActive: true,
        },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.subscriptionPlan.notFound" as const,
        };
      }

      await tx.subscriptionPlan.update({
        where: { id: input.id },
        data: {
          name: input.name,
          userLimit: input.userLimit,
          roomLimit: input.roomLimit,
          monthlyPriceKzt: input.monthlyPriceKzt,
          isActive: input.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: null,
          userId: session.userId,
          eventType: "SUBSCRIPTION_PLAN_UPDATE",
          entityType: "SubscriptionPlan",
          entityId: input.id,
          outcome: "SUCCESS",
          payload: {
            before: {
              name: current.name,
              userLimit: current.userLimit,
              roomLimit: current.roomLimit,
              monthlyPriceKzt: current.monthlyPriceKzt,
              isActive: current.isActive,
            },
            after: {
              name: input.name,
              userLimit: input.userLimit,
              roomLimit: input.roomLimit,
              monthlyPriceKzt: input.monthlyPriceKzt,
              isActive: input.isActive,
            },
          },
        },
      });

      return { ok: true as const, id: input.id };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    revalidatePath(ADMIN_SUBSCRIPTIONS_PATH);
    // Лимиты плана меняются «на месте» (Req 11.6) — это влияет на каждый
    // тенант, у которого назначен этот план; сбрасываем и список тенантов.
    revalidatePath(ADMIN_TENANTS_PATH);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[subscription-plan:update] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.subscriptionPlan.unknown",
    };
  }
}

// =========================================================================
// assignPlanToTenantAction (Req 11.6)
// =========================================================================

export async function assignPlanToTenantAction(
  _prev: AssignPlanActionState,
  formData: FormData,
): Promise<AssignPlanActionState> {
  const session = await requireRole("SUPER_ADMIN").global();

  const parsed = assignPlanSchema.safeParse({
    tenantId: formData.get("tenantId"),
    subscriptionPlanId: formData.get("subscriptionPlanId"),
  });
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.subscriptionPlan.unknown",
    };
  }

  const { tenantId, subscriptionPlanId } = parsed.data;

  try {
    const result = await prisma.$transaction(async (tx) => {
      const plan = await tx.subscriptionPlan.findUnique({
        where: { id: subscriptionPlanId },
        select: { id: true, name: true, isActive: true },
      });
      if (!plan) {
        return {
          ok: false as const,
          formError: "errors.subscriptionPlan.notFound" as const,
        };
      }
      // Req 11.6: назначать осмысленно только активный план.
      if (!plan.isActive) {
        return {
          ok: false as const,
          formError: "errors.subscriptionPlan.planInactive" as const,
        };
      }

      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, subscriptionPlanId: true },
      });
      if (!tenant) {
        return {
          ok: false as const,
          formError: "errors.subscriptionPlan.tenantNotFound" as const,
        };
      }

      await tx.tenant.update({
        where: { id: tenantId },
        data: { subscriptionPlanId },
      });

      // Req 11.6: фиксируем изменение плана тенанта в аудите. tenantId
      // здесь — целевой тенант (запись видна в его аудите).
      await tx.auditLog.create({
        data: {
          tenantId,
          userId: session.userId,
          eventType: "SUBSCRIPTION_PLAN_ASSIGN",
          entityType: "Tenant",
          entityId: tenantId,
          outcome: "SUCCESS",
          payload: {
            previousPlanId: tenant.subscriptionPlanId,
            newPlanId: subscriptionPlanId,
            planName: plan.name,
          },
        },
      });

      return { ok: true as const, tenantId };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    revalidatePath(ADMIN_TENANTS_PATH);
    return { ok: true, tenantId: result.tenantId };
  } catch (err) {
    console.error("[subscription-plan:assign] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.subscriptionPlan.unknown",
    };
  }
}
