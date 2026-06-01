"use server";

import { AuthError } from "next-auth";
import { z } from "zod";

import { signIn, signOut } from "@/auth";
import { sanitizeReturnTo } from "@/lib/return-to";

/**
 * Hotel PMS — Server Actions for /login + /logout (tasks 2.3, 2.7).
 *
 * `loginAction` обрабатывает submit формы login. Возвращает дискриминированный
 * объект-результат, который рендерится через `useFormState` без редиректа на
 * клиенте (на успехе сам Auth.js делает redirect на `redirectTo`).
 *
 * `redirectTo` (Req 2.10) приходит из скрытого поля формы и потому
 * client-controlled. Перед передачей в `signIn` прогоняем его через
 * `sanitizeReturnTo` (anti open-redirect) ещё раз — defense-in-depth
 * поверх санитайзинга на странице `/login`. Так после успешного входа
 * пользователь возвращается строго на безопасный внутренний путь.
 *
 * Единое локализованное сообщение об ошибке (Req 2.12) — здесь это `errorKey`,
 * который UI преобразует в строку через i18n. На фазе 2.3 i18n ещё нет,
 * поэтому в UI просто хардкодим русский текст. Подменим на `useTranslations`
 * после задачи 12.8.
 *
 * Lockout (Req 2.13) реализован в `authorize` (task 2.4): `signIn` бросает
 * `CredentialsSignin` для любого fail, и UI показывает «Неверный email
 * или пароль» (Req 2.12).
 */

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  // Опционально — пустая строка → undefined.
  tenantSlug: z
    .string()
    .max(40)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  redirectTo: z.string().max(2000).optional(),
});

export type LoginActionResult =
  | { ok: true } // на самом деле Auth.js перехватит redirect раньше
  | { ok: false; errorKey: "invalid_credentials" | "validation" | "unknown" };

/**
 * Выполняет вход через `Credentials`-провайдер Auth.js.
 *
 * Особенность Auth.js v5: при успехе `signIn(...)` бросает специальное
 * `NEXT_REDIRECT`-исключение, которое Next.js корректно обрабатывает.
 * Мы НЕ должны его глотать — иначе redirect не сработает. Поэтому
 * ловим только `AuthError` (например, `CredentialsSignin`).
 */
export async function loginAction(
  _prev: LoginActionResult | undefined,
  formData: FormData,
): Promise<LoginActionResult> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    tenantSlug: formData.get("tenantSlug"),
    redirectTo: formData.get("redirectTo"),
  });
  if (!parsed.success) {
    return { ok: false, errorKey: "validation" };
  }

  const { email, password, tenantSlug, redirectTo } = parsed.data;

  try {
    await signIn("credentials", {
      email,
      password,
      tenantSlug: tenantSlug ?? "",
      // Anti open-redirect: только безопасный внутренний путь (Req 2.10).
      redirectTo: sanitizeReturnTo(redirectTo),
    });
    // Недостижимо при успехе (signIn бросит NEXT_REDIRECT).
    return { ok: true };
  } catch (err) {
    // NEXT_REDIRECT и иные внутренние сигналы Next должны пробрасываться.
    if (err instanceof AuthError) {
      // Любая ошибка Credentials → единое сообщение Req 2.12.
      return { ok: false, errorKey: "invalid_credentials" };
    }
    throw err;
  }
}

/**
 * Server Action выхода. Чистит JWT-cookie (Auth.js делает это сам)
 * и редиректит на `/login`.
 */
export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
