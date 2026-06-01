"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type Locale } from "@hotel-pms/shared";

import {
  assignPlanToTenantAction,
  type AssignPlanActionState,
} from "../subscriptions/actions";
import { localizeSubscriptionPlanError } from "../subscriptions/validation";

/**
 * Hotel PMS — клиентский менеджер тенантов для assign плана (task 3.7,
 * Req 11.6, 14.1, 14.5, 14.6). SUPER_ADMIN: таблица тенантов с текущим
 * планом + диалог назначения активного плана.
 */

export interface AdminTenantRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly planId: string | null;
  readonly planName: string | null;
}

export interface PlanOption {
  readonly id: string;
  readonly label: string;
}

export interface TenantsManagerProps {
  readonly rows: readonly AdminTenantRow[];
  /** Только активные планы — назначать можно лишь их (Req 11.6). */
  readonly planOptions: readonly PlanOption[];
  readonly locale: Locale;
}

export function TenantsManager({
  rows,
  planOptions,
  locale,
}: TenantsManagerProps): JSX.Element {
  const [assigning, setAssigning] = useState<AdminTenantRow | null>(null);

  return (
    <section aria-labelledby="tenants-heading" className="flex flex-col gap-4">
      <div>
        <h1
          id="tenants-heading"
          className="text-2xl font-semibold tracking-tight"
        >
          Тенанты
        </h1>
        <p className="text-sm text-muted-foreground">
          Отели в системе и назначенные им планы подписки.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Пока нет ни одного тенанта.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Отель</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>Текущий план</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell className="font-mono text-xs">{row.slug}</TableCell>
                <TableCell>
                  {row.planName ? (
                    <Badge variant="secondary">{row.planName}</Badge>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      Не назначен
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setAssigning(row)}
                    disabled={planOptions.length === 0}
                  >
                    Назначить план
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {planOptions.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          Нет активных планов для назначения. Создайте план в разделе «Планы
          подписки».
        </p>
      ) : null}

      <AssignDialog
        open={assigning !== null}
        onOpenChange={(open) => {
          if (!open) setAssigning(null);
        }}
        tenant={assigning ?? undefined}
        planOptions={planOptions}
        locale={locale}
      />
    </section>
  );
}

interface AssignDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tenant?: AdminTenantRow;
  readonly planOptions: readonly PlanOption[];
  readonly locale: Locale;
}

function AssignDialog({
  open,
  onOpenChange,
  tenant,
  planOptions,
  locale,
}: AssignDialogProps): JSX.Element {
  const [state, formAction] = useFormState<AssignPlanActionState, FormData>(
    async (prev, formData) => {
      const result = await assignPlanToTenantAction(prev, formData);
      if (result?.ok) {
        onOpenChange(false);
      }
      return result;
    },
    undefined,
  );

  const formError =
    state && state.ok === false && state.formError
      ? localizeSubscriptionPlanError(state.formError, locale)
      : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Назначить план</DialogTitle>
          <DialogDescription>
            {tenant ? `Отель «${tenant.name}» (${tenant.slug}).` : null} Новые
            лимиты применяются сразу.
          </DialogDescription>
        </DialogHeader>

        <form
          action={formAction}
          className="flex flex-col gap-4"
          key={tenant?.id ?? "none"}
        >
          {tenant ? (
            <input type="hidden" name="tenantId" value={tenant.id} />
          ) : null}

          <FormField id="assign-plan" label="План подписки" required>
            <NativeSelect
              name="subscriptionPlanId"
              defaultValue={tenant?.planId ?? planOptions[0]?.id ?? ""}
              required
            >
              {planOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>

          {formError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Отмена
            </Button>
            <SubmitButton />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SubmitButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Сохраняем…" : "Назначить"}
    </Button>
  );
}
