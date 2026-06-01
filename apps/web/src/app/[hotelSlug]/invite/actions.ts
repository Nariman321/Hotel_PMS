"use server";

import { createHash } from "node:crypto";

import { prisma, withTenant } from "@hotel-pms/db";

import { hashPassword } from "@/lib/passwords";
import { resolveTenant } from "@/lib/tenant";

import {
  activateInvitationSchema,
  fieldErrorsFromZod,
  type ActivateInvitationErrorKey,
  type ActivateInvitationFieldErrors,
} from "./validation";

/**
 * Hotel PMS — активация приглашения сотрудника (task 10.8, Req 19.16,
 * 19.17, 19.18).
 *
 * Публичное действие (без сессии): получатель письма открывает
 * `/{hotelSlug}/invite/{token}`, задаёт ФИО и пароль. По валидному токену
 * (PENDING + не истёк) атомарно: создаётся User в тенанте приглашения с
 * ролью приглашения и bcrypt-паролем (Req 2.2); Invitation → ACCEPTED;
 * tokenHash обнуляется (токен использован); пишется аудит. Невалидный/
 * истёкший/использованный токен → отказ без изменения состояния (Req 19.18).
 *
 * Токен хранится только как SHA-256 хэш (как booking/staff invite); сюда
 * приходит сырой токен из URL, мы хэшируем и ищем по `tokenHash`.
 */

export type ActivateInvitationState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: ActivateInvitationFieldErrors;
      readonly formError?: ActivateInvitationErrorKey;
    }
  | { readonly ok: true };

export async function activateInvitationAction(
  rawToken: string,
  _prev: ActivateInvitationState,
  formData: FormData,
): Promise<ActivateInvitationState> {
  const tenant = await resolveTenant();

  if (typeof rawToken !== "string" || rawToken.length < 32) {
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.activate.invalidToken",
    };
  }

  const parsed = activateInvitationSchema.safeParse({
    fullName: formData.get("fullName"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const input = parsed.data;
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const passwordHash = await hashPassword(input.password);

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const invitation = await tx.invitation.findFirst({
        where: {
          tenantId: tenant.id,
          tokenHash,
          status: "PENDING",
        },
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
          language: true,
        },
      });
      if (!invitation) {
        return {
          ok: false as const,
          formError: "errors.activate.invalidToken" as const,
        };
      }
      // Req 19.18: истёкший токен — отказ.
      if (invitation.expiresAt.getTime() < Date.now()) {
        return {
          ok: false as const,
          formError: "errors.activate.invalidToken" as const,
        };
      }

      // На случай гонки: учётка с этим email уже создана в тенанте.
      const existingUser = await tx.user.findFirst({
        where: { tenantId: tenant.id, email: invitation.email },
        select: { id: true },
      });
      if (existingUser) {
        return {
          ok: false as const,
          formError: "errors.activate.invalidToken" as const,
        };
      }

      const user = await tx.user.create({
        data: {
          tenantId: tenant.id,
          email: invitation.email,
          passwordHash,
          role: invitation.role,
          fullName: input.fullName,
          preferredLocale: invitation.language,
          isActive: true,
        },
        select: { id: true },
      });

      // Invitation → ACCEPTED, токен использован (tokenHash обнуляем,
      // чтобы повторная активация по той же ссылке не прошла). tokenHash
      // — обязательное уникальное поле, поэтому ставим уникальный маркер.
      await tx.invitation.update({
        where: { id: invitation.id },
        data: {
          status: "ACCEPTED",
          acceptedAt: new Date(),
          tokenHash: `used:${invitation.id}`,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          eventType: "INVITATION_ACCEPT",
          entityType: "Invitation",
          entityId: invitation.id,
          outcome: "SUCCESS",
          payload: {
            role: invitation.role,
            emailDomain: invitation.email.split("@")[1] ?? null,
          },
        },
      });
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          eventType: "USER_CREATE",
          entityType: "User",
          entityId: user.id,
          outcome: "SUCCESS",
          payload: { role: invitation.role, via: "invitation" },
        },
      });

      return { ok: true as const };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }
    return { ok: true };
  } catch (err) {
    console.error("[invite:activate] failed", err);
    return { ok: false, fieldErrors: {}, formError: "errors.activate.unknown" };
  }
}
