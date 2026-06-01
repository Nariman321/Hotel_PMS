"use client";

import { useFormState, useFormStatus } from "react-dom";

import { loginAction, type LoginActionResult } from "./actions";

/**
 * Hotel PMS — login form (task 2.3, минимальная вёрстка).
 *
 * Использует React 18 `useFormState` + `useFormStatus`, чтобы:
 *   - получать `LoginActionResult` от Server Action и рендерить
 *     единое сообщение об ошибке (Req 2.12);
 *   - дизейблить кнопку submit на время отправки (UX).
 *
 * Полированная вёрстка / валидация на лету / shadcn/ui — задача 12.
 * Здесь голый Tailwind, минимум семантики, focus-style и aria-label
 * сохранены (WCAG 2.1 AA — Req 14.10–14.12).
 */

interface LoginFormProps {
  redirectTo: string;
}

const initialState: LoginActionResult | undefined = undefined;

const ERROR_MESSAGE = "Неверный email или пароль";

export function LoginForm({ redirectTo }: LoginFormProps): JSX.Element {
  const [state, formAction] = useFormState(loginAction, initialState);

  return (
    <form action={formAction} className="flex w-full flex-col gap-4" noValidate>
      <input type="hidden" name="redirectTo" value={redirectTo} />

      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Email</span>
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={254}
          className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">Пароль</span>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
          minLength={8}
          maxLength={128}
          className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">
          Slug отеля{" "}
          <span className="text-neutral-500">
            (только для сотрудников отеля)
          </span>
        </span>
        <input
          type="text"
          name="tenantSlug"
          autoComplete="off"
          maxLength={40}
          pattern="[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?"
          placeholder="grand-almaty"
          className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-900"
        />
      </label>

      {state?.ok === false ? (
        <p
          role="alert"
          aria-live="polite"
          className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {ERROR_MESSAGE}
        </p>
      ) : null}

      <SubmitButton />
    </form>
  );
}

function SubmitButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "Входим…" : "Войти"}
    </button>
  );
}
