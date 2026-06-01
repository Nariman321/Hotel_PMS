import type { Metadata } from "next";
import { cookies } from "next/headers";
import { createHash } from "node:crypto";

import { withTenant } from "@hotel-pms/db";

import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { resolveTenant } from "@/lib/tenant";

import { InviteForm } from "../invite-form";
import { localizeActivateError } from "../validation";

/**
 * Hotel PMS — публичная страница активации приглашения
 * `/{hotelSlug}/invite/[token]` (task 10.8, Req 19.16, 19.17, 19.18).
 *
 * Без сессии (middleware пропускает `/{slug}/invite/*`). Проверяет токен
 * (PENDING + не истёк) и показывает форму установки пароля либо
 * локализованное сообщение о недействительном приглашении (Req 19.18).
 * Язык сообщений — язык приглашения (Req 19.18); если приглашение не
 * найдено, берём локаль из cookie как запасной.
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Активация приглашения",
};

export const dynamic = "force-dynamic";

interface InvitePageProps {
  readonly params: { readonly hotelSlug: string; readonly token: string };
}

export default async function InvitePage({
  params,
}: InvitePageProps): Promise<JSX.Element> {
  const tenant = await resolveTenant();
  const cookieLocale = parseLocaleCookie(
    cookies().get(LOCALE_COOKIE_NAME)?.value,
  );

  const token = params.token;
  const tokenHash =
    typeof token === "string" && token.length >= 32
      ? createHash("sha256").update(token).digest("hex")
      : null;

  const invitation = tokenHash
    ? await withTenant(tenant.id, async (tx) =>
        tx.invitation.findFirst({
          where: { tenantId: tenant.id, tokenHash, status: "PENDING" },
          select: { email: true, expiresAt: true, language: true },
        }),
      )
    : null;

  const valid =
    invitation !== null && invitation.expiresAt.getTime() >= Date.now();
  const locale = invitation?.language ?? cookieLocale;
  const loginHref = `/login?tenant=${tenant.slug}`;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 py-8">
      {valid && invitation ? (
        <InviteForm
          token={token}
          locale={locale}
          loginHref={loginHref}
          email={invitation.email}
        />
      ) : (
        <div className="flex flex-col gap-3 rounded-lg border bg-card p-6">
          <h1 className="text-xl font-semibold">Приглашение недействительно</h1>
          <p className="text-sm text-muted-foreground">
            {localizeActivateError("errors.activate.invalidToken", locale)}
          </p>
        </div>
      )}
    </div>
  );
}
