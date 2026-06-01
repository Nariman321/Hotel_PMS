/**
 * Hotel PMS — чистое ядро верификации Turnstile (task 8.8, Req 17.32,
 * 17.33). Без `server-only`, чтобы юнит-тестировать env-gating и разбор
 * ответа Cloudflare. Серверная обёртка — `turnstile.ts`.
 */

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Включён ли Bot_Challenge (задан секретный ключ Turnstile). */
export function isTurnstileEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    typeof env.TURNSTILE_SECRET_KEY === "string" &&
    env.TURNSTILE_SECRET_KEY.length > 0
  );
}

/** Публичный site-key для рендера виджета на клиенте (или null). */
export function turnstileSiteKey(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  return env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? null;
}

export type TurnstileResult =
  | { readonly ok: true; readonly skipped?: boolean }
  | {
      readonly ok: false;
      readonly reason: "missing_token" | "verification_failed" | "error";
    };

/**
 * Проверяет Turnstile-токен через Cloudflare siteverify (Req 17.32, 17.33).
 * Если защита не сконфигурирована — пропускает (`skipped`), что позволяет
 * работать в dev/CI без ключей. `fail-closed` при сетевой ошибке.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  remoteIp?: string | null,
  env: NodeJS.ProcessEnv = process.env,
): Promise<TurnstileResult> {
  if (!isTurnstileEnabled(env)) {
    return { ok: true, skipped: true };
  }
  if (typeof token !== "string" || token.length === 0) {
    return { ok: false, reason: "missing_token" };
  }

  try {
    const body = new URLSearchParams();
    body.set("secret", env.TURNSTILE_SECRET_KEY as string);
    body.set("response", token);
    if (remoteIp) {
      body.set("remoteip", remoteIp);
    }
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) {
      return { ok: false, reason: "error" };
    }
    const data = (await res.json()) as { success?: boolean };
    return data.success === true
      ? { ok: true }
      : { ok: false, reason: "verification_failed" };
  } catch {
    return { ok: false, reason: "error" };
  }
}
