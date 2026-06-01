"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";

import { createStaffInvitation } from "@/lib/invitations";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  fieldErrorsFromZod,
  inviteStaffSchema,
  rawInviteStaffFromFormData,
  type InviteStaffErrorKey,
  type InviteStaffFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Action `inviteStaff` (task 10.7, Req 19.12, 19.13,
 * 19.14).
 *
 * Только HOTEL_OWNER своего тенанта (`requireRole`). Создаёт Invitation и
 * ставит письмо-приглашение в outbox в одной транзакции через общий helper
 * `createStaffInvitation` (Req 19.13: «создание Invitation в одной
 * транзакции с EmailOutbox задачей»). Дедуп активного User / PENDING
 * приглашения (Req 19.14). Email-уровневый и тенантный лимиты приглашений
 * (Req 19.21–19.24) подключаются в task 10.10.
 */

export type InviteStaffActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: InviteStaffFieldErrors;
      readonly formError?: InviteStaffErrorKey;
    }
  | {
      readonly ok: true;
      readonly invitationId: string;
      readonly email: string;
    };

export async function inviteStaffAction(
  _prev: InviteStaffActionState,
  formData: FormData,
): Promise<InviteStaffActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = inviteStaffSchema.safeParse(
    rawInviteStaffFromFormData(formData),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const input = parsed.data;

  const result = await createStaffInvitation({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantLocale: tenant.defaultLocale,
    tenantTimezone: tenant.timezone,
    createdByUserId: session.userId,
    email: input.email,
    role: input.role,
    via: "settings",
  });

  if (!result.ok) {
    if (result.reason === "email_taken") {
      return { ok: false, fieldErrors: { email: "errors.invite.emailTaken" } };
    }
    if (result.reason === "rate_limited") {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.invite.rateLimited",
      };
    }
    return { ok: false, fieldErrors: {}, formError: "errors.invite.unknown" };
  }

  revalidatePath(`/${tenant.slug}/settings/staff`);
  return { ok: true, invitationId: result.invitationId, email: input.email };
}

/**
 * Hotel PMS — отзыв приглашения (task 10.9, Req 19.19, 19.20).
 *
 * Только HOTEL_OWNER. Переводит PENDING Invitation в REVOKED и делает
 * tokenHash недействительным (Req 19.19). Уже отправленные письма не
 * отзываются; неотправленные (PENDING outbox) Email_Service пропустит,
 * т.к. при отправке проверяет, что связанное приглашение всё ещё PENDING
 * (Req 19.20, см. worker `processEmailOutbox`).
 */
export type RevokeInvitationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly formError: InviteStaffErrorKey };

export async function revokeInvitationAction(
  invitationId: string,
): Promise<RevokeInvitationResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  if (typeof invitationId !== "string" || invitationId.length === 0) {
    return { ok: false, formError: "errors.invite.unknown" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const invitation = await tx.invitation.findFirst({
        where: { id: invitationId, tenantId: tenant.id, status: "PENDING" },
        select: { id: true, email: true },
      });
      if (!invitation) {
        return { ok: false as const };
      }

      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: "REVOKED", tokenHash: `revoked:${invitation.id}` },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "INVITATION_REVOKE",
          entityType: "Invitation",
          entityId: invitation.id,
          outcome: "SUCCESS",
          payload: { emailDomain: invitation.email.split("@")[1] ?? null },
        },
      });

      return { ok: true as const };
    });

    if (!result.ok) {
      return { ok: false, formError: "errors.invite.unknown" };
    }

    revalidatePath(`/${tenant.slug}/settings/staff`);
    return { ok: true };
  } catch (err) {
    console.error("[invite:revoke] failed", err);
    return { ok: false, formError: "errors.invite.unknown" };
  }
}
