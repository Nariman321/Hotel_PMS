"use server";

import { revalidatePath } from "next/cache";

import { prisma, withTenant } from "@hotel-pms/db";

import { createStaffInvitation } from "@/lib/invitations";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { setSetupFlag } from "./setup-progress";
import {
  STAFF_INVITE_MAX,
  fieldErrorsFromZod,
  rawStaffInviteFromFormData,
  staffInviteSchema,
  type StaffInviteErrorKey,
  type StaffInviteFieldErrors,
} from "./staff-validation";

/**
 * Hotel PMS — Server Actions шага STAFF_USERS Onboarding_Wizard (task 9.6,
 * 10.6, 10.7, Req 18.13, 19.12–19.15, 13.3, 13.4, 18.14, 18.18).
 *
 * `addStaffInviteAction` создаёт PENDING Invitation (RECEPTIONIST |
 * HOUSEKEEPER) и ставит письмо-приглашение в outbox через общий helper
 * `createStaffInvitation` (token 256 бит, дедуп, аудит). Лимит шага — не
 * более 50 PENDING приглашений (Req 18.13) — проверяется до создания.
 *
 * `completeStaffStepAction` завершает шаг БЕЗ требования минимума: шаг
 * можно пропустить (Req 18.13). Ставит `setupStaffUsers = true` + аудит
 * Setup_Progress (Req 18.14, 18.18). STAFF_USERS — необязательный шаг и
 * не влияет на завершённость онбординга (Req 18.4/18.15).
 */

export type AddStaffInviteActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: StaffInviteFieldErrors;
      readonly formError?: StaffInviteErrorKey;
    }
  | { readonly ok: true; readonly id: string; readonly email: string };

export async function addStaffInviteAction(
  _prev: AddStaffInviteActionState,
  formData: FormData,
): Promise<AddStaffInviteActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = staffInviteSchema.safeParse(
    rawStaffInviteFromFormData(formData),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const input = parsed.data;

  // Лимит шага (Req 18.13): не больше 50 PENDING приглашений за онбординг.
  try {
    const pendingCount = await withTenant(tenant.id, async (tx) =>
      tx.invitation.count({
        where: { tenantId: tenant.id, status: "PENDING" },
      }),
    );
    if (pendingCount >= STAFF_INVITE_MAX) {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.onboarding.staff.limitReached",
      };
    }
  } catch (err) {
    console.error("[onboarding:staff:add] count failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.staff.unknown",
    };
  }

  // Создание Invitation + outbox-письмо + аудит в одной транзакции
  // (Req 19.13, 19.15, общий helper task 10.6/10.7).
  const result = await createStaffInvitation({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantLocale: tenant.defaultLocale,
    tenantTimezone: tenant.timezone,
    createdByUserId: session.userId,
    email: input.email,
    role: input.role,
    via: "onboarding",
  });

  if (!result.ok) {
    if (result.reason === "email_taken") {
      return {
        ok: false,
        fieldErrors: { email: "errors.onboarding.staff.emailTaken" },
      };
    }
    if (result.reason === "rate_limited") {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.onboarding.staff.limitReached",
      };
    }
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.staff.unknown",
    };
  }

  revalidatePath(`/${tenant.slug}/onboarding`);
  return { ok: true, id: result.invitationId, email: input.email };
}

/** Результат завершения/пропуска шага STAFF_USERS. */
export type CompleteStaffStepResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly formError: StaffInviteErrorKey };

/**
 * Завершает (или пропускает) шаг STAFF_USERS. Минимум не требуется
 * (Req 18.13 — шаг можно пропустить). Ставит `setupStaffUsers = true`
 * + аудит Setup_Progress (Req 18.14, 18.18).
 */
export async function completeStaffStepAction(): Promise<CompleteStaffStepResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  try {
    await prisma.$transaction(async (tx) => {
      await setSetupFlag(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        step: "STAFF_USERS",
        value: true,
      });
    });

    revalidatePath(`/${tenant.slug}`, "layout");
    return { ok: true };
  } catch (err) {
    console.error("[onboarding:staff:complete] failed", err);
    return { ok: false, formError: "errors.onboarding.staff.unknown" };
  }
}
