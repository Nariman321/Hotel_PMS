import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { Prisma, enqueueEmail, withTenant } from "@hotel-pms/db";
import { formatDateTime, maskEmail, type Locale } from "@hotel-pms/shared";

/**
 * Hotel PMS — общий helper создания приглашения сотрудника (tasks 10.6,
 * 10.7, Req 19.12, 19.13, 19.14, 19.15).
 *
 * `createStaffInvitation` в ОДНОЙ транзакции (`withTenant`, RLS):
 *   1. дедуп — активный User или PENDING Invitation с этим email → отказ;
 *   2. создаёт Invitation (PENDING) с 256-битным токеном (хранится только
 *      SHA-256 хэш) и сроком действия;
 *   3. ставит письмо `STAFF_INVITATION` в outbox (`enqueueEmail`) со
 *      ссылкой активации `/{slug}/invite/{rawToken}` и сроком действия
 *      (Req 19.13, 19.15) — в той же транзакции (Req 19.2, 19.6);
 *   4. пишет аудит `INVITATION_CREATE` (email маскируется — Req 19.26).
 *
 * Используется и Onboarding_Wizard (шаг STAFF_USERS), и отдельным
 * Server Action `inviteStaff`. Локализованные сообщения об ошибках
 * остаются на стороне вызывающего (у них свои наборы ключей).
 */

/** Срок действия приглашения по умолчанию — 7 дней. */
export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Лимит Staff_Invitation_Email на тенант за 24 часа (Req 19.21). */
export const STAFF_INVITE_TENANT_LIMIT_24H = 50;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/** Роли, доступные для приглашения (Req 19.12). */
export type InvitableRole = "RECEPTIONIST" | "HOUSEKEEPER";

export interface CreateStaffInvitationInput {
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly tenantLocale: Locale;
  readonly tenantTimezone: string;
  readonly createdByUserId: string;
  readonly email: string;
  readonly role: InvitableRole;
  /** Язык письма приглашения (Req 19.7); по умолчанию язык тенанта. */
  readonly language?: Locale;
  /** Метка источника для аудита (`onboarding` | `settings`). */
  readonly via?: string;
}

export type CreateStaffInvitationResult =
  | { readonly ok: true; readonly invitationId: string }
  | {
      readonly ok: false;
      readonly reason: "email_taken" | "rate_limited" | "conflict" | "unknown";
    };

/**
 * Создаёт приглашение + outbox-письмо + аудит в одной транзакции.
 * Возвращает дискриминированный результат; вызывающий мапит `reason` в
 * локализованную ошибку своего набора.
 */
export async function createStaffInvitation(
  input: CreateStaffInvitationInput,
): Promise<CreateStaffInvitationResult> {
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
  const language = input.language ?? input.tenantLocale;

  try {
    const result = await withTenant(input.tenantId, async (tx) => {
      // Req 19.21, 19.22: не более 50 Staff_Invitation_Email на тенант в
      // скользящем окне 24 часа. Считаем созданные за окно приглашения
      // (каждое ставит ровно одно письмо в очередь).
      const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);
      const recentCount = await tx.invitation.count({
        where: { tenantId: input.tenantId, createdAt: { gte: since } },
      });
      if (recentCount >= STAFF_INVITE_TENANT_LIMIT_24H) {
        return { ok: false as const, reason: "rate_limited" as const };
      }

      // Дедуп: активный User с этим email в тенанте.
      const existingUser = await tx.user.findFirst({
        where: { tenantId: input.tenantId, email: input.email },
        select: { id: true },
      });
      if (existingUser) {
        return { ok: false as const, reason: "email_taken" as const };
      }

      // Дедуп: уже есть PENDING приглашение (partial unique index
      // `Invitation_tenantId_email_pending_key`).
      const existingInvite = await tx.invitation.findFirst({
        where: {
          tenantId: input.tenantId,
          email: input.email,
          status: "PENDING",
        },
        select: { id: true },
      });
      if (existingInvite) {
        return { ok: false as const, reason: "email_taken" as const };
      }

      const invitation = await tx.invitation.create({
        data: {
          tenantId: input.tenantId,
          email: input.email,
          role: input.role,
          tokenHash,
          language,
          expiresAt,
          status: "PENDING",
          createdBy: input.createdByUserId,
        },
        select: { id: true },
      });

      // Письмо-приглашение в outbox (Req 19.13, 19.15) — в той же
      // транзакции (Req 19.2, 19.6). Ссылка активации и срок действия.
      await enqueueEmail(tx, {
        tenantId: input.tenantId,
        type: "STAFF_INVITATION",
        recipientEmail: input.email,
        language,
        relatedEntityId: invitation.id,
        payload: {
          invitePath: `/${input.tenantSlug}/invite/${rawToken}`,
          role: input.role,
          expiresText: formatDateTime(expiresAt, input.tenantTimezone),
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: input.tenantId,
          userId: input.createdByUserId,
          eventType: "INVITATION_CREATE",
          entityType: "Invitation",
          entityId: invitation.id,
          outcome: "SUCCESS",
          payload: {
            via: input.via ?? "settings",
            role: input.role,
            // Email маскируется в аудите (Req 19.26, 19.28): i***@d***.kz.
            maskedEmail: maskEmail(input.email),
            expiresAt: expiresAt.toISOString(),
          },
        },
      });

      return { ok: true as const, invitationId: invitation.id };
    });

    return result;
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // Гонка по PENDING-уникальности email.
      return { ok: false, reason: "email_taken" };
    }
    console.error("[invitations:create] failed", err);
    return { ok: false, reason: "unknown" };
  }
}
