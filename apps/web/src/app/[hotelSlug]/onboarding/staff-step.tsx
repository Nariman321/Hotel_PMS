"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useFormState, useFormStatus } from "react-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { type Locale } from "@hotel-pms/shared";

import {
  addStaffInviteAction,
  completeStaffStepAction,
  type AddStaffInviteActionState,
} from "./staff-actions";
import {
  STAFF_INVITE_MAX,
  STAFF_INVITE_ROLES,
  localizeStaffInviteError,
  type StaffInviteField,
  type StaffInviteRole,
} from "./staff-validation";

/**
 * Hotel PMS — шаг STAFF_USERS Onboarding_Wizard (task 9.6, Req 18.13,
 * 18.14, 18.17).
 *
 * Список отправленных приглашений + форма добавления (email + роль).
 * Шаг необязательный: кнопка «Завершить» доступна всегда, даже без
 * приглашений (Req 18.13). Завершение ведёт к экрану финиша визарда.
 */
export interface StaffInviteRow {
  readonly id: string;
  readonly email: string;
  readonly role: string;
}

export interface StaffStepProps {
  readonly invites: readonly StaffInviteRow[];
  readonly locale: Locale;
  readonly nextHref: string;
}

const ROLE_LABELS: Record<StaffInviteRole, string> = {
  RECEPTIONIST: "Администратор стойки",
  HOUSEKEEPER: "Горничная",
};

function fieldError(
  state: AddStaffInviteActionState,
  field: StaffInviteField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeStaffInviteError(key, locale) : undefined;
}

export function StaffStep({
  invites,
  locale,
  nextHref,
}: StaffStepProps): JSX.Element {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);

  const [state, formAction] = useFormState<AddStaffInviteActionState, FormData>(
    async (prev, formData) => {
      const result = await addStaffInviteAction(prev, formData);
      if (result?.ok) {
        setFormKey((k) => k + 1);
        router.refresh();
      }
      return result;
    },
    undefined,
  );

  const formError =
    state && state.ok === false && state.formError
      ? localizeStaffInviteError(state.formError, locale)
      : undefined;

  const limitReached = invites.length >= STAFF_INVITE_MAX;

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        Необязательный шаг: можно пригласить сотрудников сейчас или пропустить и
        сделать это позже.
      </p>

      <section aria-labelledby="ob-staff-list" className="flex flex-col gap-3">
        <h3 id="ob-staff-list" className="text-sm font-semibold">
          Приглашения ({invites.length} из {STAFF_INVITE_MAX})
        </h3>
        {invites.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            Пока нет приглашений.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {invites.map((it) => (
              <li
                key={it.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
              >
                <span className="font-medium">{it.email}</span>
                <Badge variant="secondary">
                  {ROLE_LABELS[it.role as StaffInviteRole] ?? it.role}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!limitReached ? (
        <section
          aria-labelledby="ob-staff-add"
          className="flex flex-col gap-4 rounded-lg border bg-card p-4"
        >
          <h3 id="ob-staff-add" className="text-sm font-semibold">
            Пригласить сотрудника
          </h3>

          <form
            action={formAction}
            className="flex flex-col gap-4"
            key={formKey}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                id="ob-staff-email"
                label="Email"
                required
                className="sm:col-span-2"
                error={fieldError(state, "email", locale)}
              >
                <Input
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  placeholder="user@example.kz"
                  autoComplete="off"
                />
              </FormField>
              <FormField
                id="ob-staff-role"
                label="Роль"
                required
                error={fieldError(state, "role", locale)}
              >
                <NativeSelect name="role" required defaultValue="RECEPTIONIST">
                  {STAFF_INVITE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>

            {formError ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </p>
            ) : null}

            <div className="flex justify-end">
              <AddButton />
            </div>
          </form>
        </section>
      ) : (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          Достигнут лимит приглашений на этом шаге ({STAFF_INVITE_MAX}).
        </p>
      )}

      <FinishRow
        locale={locale}
        nextHref={nextHref}
        hasInvites={invites.length > 0}
      />
    </div>
  );
}

function AddButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" disabled={pending}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      {pending ? "Отправляем…" : "Пригласить"}
    </Button>
  );
}

function FinishRow({
  locale,
  nextHref,
  hasInvites,
}: {
  locale: Locale;
  nextHref: string;
  hasInvites: boolean;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onFinish = (): void => {
    setError(null);
    startTransition(async () => {
      const result = await completeStaffStepAction();
      if (result.ok) {
        router.push(nextHref);
        router.refresh();
      } else {
        setError(localizeStaffInviteError(result.formError, locale));
      }
    });
  };

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          type="button"
          size="touch"
          onClick={onFinish}
          disabled={pending}
        >
          {pending
            ? "Сохраняем…"
            : hasInvites
              ? "Завершить настройку"
              : "Пропустить и завершить"}
        </Button>
      </div>
    </div>
  );
}
