"use client";

import { useState, useTransition } from "react";
import { useFormState, useFormStatus } from "react-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useRouter } from "next/navigation";
import { type Locale } from "@hotel-pms/shared";

import {
  inviteStaffAction,
  revokeInvitationAction,
  type InviteStaffActionState,
} from "./actions";
import {
  INVITE_ROLES,
  localizeInviteStaffError,
  type InviteRole,
  type InviteStaffField,
} from "./validation";

/**
 * Hotel PMS — управление сотрудниками: приглашения + отзыв (tasks 10.7,
 * 10.9). HOTEL_OWNER. Список PENDING приглашений и активных пользователей.
 */
export interface PendingInvite {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly expiresAt: string;
}

export interface StaffMember {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: string;
}

export interface StaffManagerProps {
  readonly invites: readonly PendingInvite[];
  readonly members: readonly StaffMember[];
  readonly locale: Locale;
}

const ROLE_LABELS: Record<InviteRole, string> = {
  RECEPTIONIST: "Администратор стойки",
  HOUSEKEEPER: "Горничная",
};

function roleLabel(role: string): string {
  return ROLE_LABELS[role as InviteRole] ?? role;
}

function fieldError(
  state: InviteStaffActionState,
  field: InviteStaffField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeInviteStaffError(key, locale) : undefined;
}

export function StaffManager({
  invites,
  members,
  locale,
}: StaffManagerProps): JSX.Element {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);

  const [state, formAction] = useFormState<InviteStaffActionState, FormData>(
    async (prev, formData) => {
      const result = await inviteStaffAction(prev, formData);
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
      ? localizeInviteStaffError(state.formError, locale)
      : undefined;

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border bg-card p-4">
        <h2 className="text-lg font-semibold">Пригласить сотрудника</h2>
        <form
          action={formAction}
          className="flex flex-wrap items-end gap-3"
          key={formKey}
        >
          <FormField
            id="staff-email"
            label="Email"
            required
            error={fieldError(state, "email", locale)}
          >
            <Input
              name="email"
              type="email"
              required
              maxLength={254}
              placeholder="user@example.kz"
            />
          </FormField>
          <FormField
            id="staff-role"
            label="Роль"
            required
            error={fieldError(state, "role", locale)}
          >
            <NativeSelect name="role" defaultValue="RECEPTIONIST" required>
              {INVITE_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <InviteButton />
        </form>
        {formError ? (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">
          Ожидающие приглашения ({invites.length})
        </h2>
        {invites.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            Нет ожидающих приглашений.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {invites.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
              >
                <span className="flex items-center gap-2">
                  <span className="font-medium">{inv.email}</span>
                  <Badge variant="secondary">{roleLabel(inv.role)}</Badge>
                </span>
                <span className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>до {inv.expiresAt}</span>
                  <RevokeButton invitationId={inv.id} locale={locale} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Сотрудники ({members.length})</h2>
        {members.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            Пока нет активных сотрудников кроме владельца.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
              >
                <span className="flex flex-col">
                  <span className="font-medium">{m.fullName}</span>
                  <span className="text-xs text-muted-foreground">
                    {m.email}
                  </span>
                </span>
                <Badge variant="secondary">{roleLabel(m.role)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function InviteButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Отправляем…" : "Пригласить"}
    </Button>
  );
}

function RevokeButton({
  invitationId,
  locale,
}: {
  invitationId: string;
  locale: Locale;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const revoke = (): void => {
    setError(null);
    startTransition(async () => {
      const result = await revokeInvitationAction(invitationId);
      if (result.ok) {
        router.refresh();
      } else {
        setError(localizeInviteStaffError(result.formError, locale));
      }
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={revoke}
        disabled={pending}
      >
        {pending ? "…" : "Отозвать"}
      </Button>
      {error ? (
        <span role="alert" className="text-destructive">
          {error}
        </span>
      ) : null}
    </>
  );
}
