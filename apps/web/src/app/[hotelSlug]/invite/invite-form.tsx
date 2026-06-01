"use client";

import { useFormState, useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { type Locale } from "@hotel-pms/shared";

import {
  activateInvitationAction,
  type ActivateInvitationState,
} from "./actions";
import {
  FULL_NAME_MAX,
  PASSWORD_MAX,
  PASSWORD_MIN,
  localizeActivateError,
  type ActivateInvitationField,
} from "./validation";

/**
 * Hotel PMS — форма активации приглашения (task 10.8, Req 19.16, 19.17).
 *
 * Получатель задаёт ФИО и пароль (8–128). По успеху показывает экран
 * «учётная запись активирована» со ссылкой на вход. Токен передаётся в
 * Server Action через bind (не в DOM).
 */
export interface InviteFormProps {
  readonly token: string;
  readonly locale: Locale;
  readonly loginHref: string;
  readonly email: string;
}

function fieldError(
  state: ActivateInvitationState,
  field: ActivateInvitationField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeActivateError(key, locale) : undefined;
}

export function InviteForm({
  token,
  locale,
  loginHref,
  email,
}: InviteFormProps): JSX.Element {
  const boundAction = activateInvitationAction.bind(null, token);
  const [state, formAction] = useFormState<ActivateInvitationState, FormData>(
    boundAction,
    undefined,
  );

  if (state?.ok) {
    return (
      <div className="flex flex-col gap-4 rounded-lg border bg-card p-6">
        <h1 className="text-xl font-semibold">Учётная запись активирована</h1>
        <p className="text-sm text-muted-foreground">
          Теперь вы можете войти в систему, используя свой email и пароль.
        </p>
        <a
          href={loginHref}
          className="inline-flex min-h-[44px] w-fit items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Перейти ко входу
        </a>
      </div>
    );
  }

  const formError =
    state && state.ok === false && state.formError
      ? localizeActivateError(state.formError, locale)
      : undefined;

  return (
    <form
      action={formAction}
      className="flex flex-col gap-4 rounded-lg border bg-card p-6"
    >
      <div>
        <h1 className="text-xl font-semibold">Активация учётной записи</h1>
        <p className="text-sm text-muted-foreground">
          Приглашение для <span className="font-medium">{email}</span>. Задайте
          имя и пароль для входа.
        </p>
      </div>

      <FormField
        id="inv-name"
        label="Имя"
        required
        error={fieldError(state, "fullName", locale)}
      >
        <Input
          name="fullName"
          required
          maxLength={FULL_NAME_MAX}
          autoComplete="name"
        />
      </FormField>

      <FormField
        id="inv-password"
        label="Пароль"
        required
        hint={`От ${PASSWORD_MIN} до ${PASSWORD_MAX} символов.`}
        error={fieldError(state, "password", locale)}
      >
        <Input
          name="password"
          type="password"
          required
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          autoComplete="new-password"
        />
      </FormField>

      {formError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <div>
        <SubmitButton />
      </div>
    </form>
  );
}

function SubmitButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="touch" disabled={pending}>
      {pending ? "Активируем…" : "Активировать учётную запись"}
    </Button>
  );
}
