"use client";

import { Pencil, Plus } from "lucide-react";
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
import { Input } from "@/components/ui/input";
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
  createSubscriptionPlanAction,
  updateSubscriptionPlanAction,
  type SubscriptionPlanActionState,
} from "./actions";
import {
  localizeSubscriptionPlanError,
  PLAN_NAME_MAX,
  PLAN_PRICE_MAX,
  PLAN_ROOM_LIMIT_MAX,
  PLAN_ROOM_LIMIT_MIN,
  PLAN_USER_LIMIT_MAX,
  PLAN_USER_LIMIT_MIN,
  type SubscriptionPlanField,
} from "./validation";

/**
 * Hotel PMS — клиентский менеджер Subscription_Plan (task 3.7, Req 11.4,
 * 14.1, 14.5, 14.6, 14.11). SUPER_ADMIN: таблица планов + диалоги
 * create/edit на `useFormState` поверх Server Actions.
 */

export interface SubscriptionPlanRow {
  readonly id: string;
  readonly name: string;
  readonly userLimit: number;
  readonly roomLimit: number;
  readonly monthlyPriceKzt: number;
  readonly isActive: boolean;
  readonly tenantCount: number;
}

export interface SubscriptionsManagerProps {
  readonly rows: readonly SubscriptionPlanRow[];
  readonly locale: Locale;
}

function fieldError(
  state: SubscriptionPlanActionState,
  field: SubscriptionPlanField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeSubscriptionPlanError(key, locale) : undefined;
}

export function SubscriptionsManager({
  rows,
  locale,
}: SubscriptionsManagerProps): JSX.Element {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<SubscriptionPlanRow | null>(null);

  return (
    <section aria-labelledby="plans-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            id="plans-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            Планы подписки
          </h1>
          <p className="text-sm text-muted-foreground">
            Лимиты номеров и пользователей по тарифам SaaS.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Добавить план
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Пока нет ни одного плана подписки.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Название</TableHead>
              <TableHead className="text-right">Номера</TableHead>
              <TableHead className="text-right">Пользователи</TableHead>
              <TableHead className="text-right">Цена/мес, ₸</TableHead>
              <TableHead>Статус</TableHead>
              <TableHead className="text-right">Тенантов</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell className="text-right">{row.roomLimit}</TableCell>
                <TableCell className="text-right">{row.userLimit}</TableCell>
                <TableCell className="text-right">
                  {row.monthlyPriceKzt.toLocaleString("ru-RU")}
                </TableCell>
                <TableCell>
                  <Badge variant={row.isActive ? "success" : "secondary"}>
                    {row.isActive ? "Активен" : "Неактивен"}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">{row.tenantCount}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setEditing(row)}
                    aria-label={`Редактировать план ${row.name}`}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <PlanDialog
        mode="create"
        open={createOpen}
        onOpenChange={setCreateOpen}
        locale={locale}
      />
      <PlanDialog
        mode="edit"
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        row={editing ?? undefined}
        locale={locale}
      />
    </section>
  );
}

interface PlanDialogProps {
  readonly mode: "create" | "edit";
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly row?: SubscriptionPlanRow;
  readonly locale: Locale;
}

function PlanDialog({
  mode,
  open,
  onOpenChange,
  row,
  locale,
}: PlanDialogProps): JSX.Element {
  const action =
    mode === "create"
      ? createSubscriptionPlanAction
      : updateSubscriptionPlanAction;
  const [state, formAction] = useFormState<
    SubscriptionPlanActionState,
    FormData
  >(async (prev, formData) => {
    const result = await action(prev, formData);
    if (result?.ok) {
      onOpenChange(false);
    }
    return result;
  }, undefined);

  const formError =
    state && state.ok === false && state.formError
      ? localizeSubscriptionPlanError(state.formError, locale)
      : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Новый план подписки" : "Редактирование плана"}
          </DialogTitle>
          <DialogDescription>
            Лимиты применяются ко всем тенантам с этим планом сразу после
            сохранения.
          </DialogDescription>
        </DialogHeader>

        <form
          action={formAction}
          className="flex flex-col gap-4"
          key={row?.id ?? "create"}
        >
          {mode === "edit" && row ? (
            <input type="hidden" name="id" value={row.id} />
          ) : null}

          <FormField
            id="plan-name"
            label="Название плана"
            required
            error={fieldError(state, "name", locale)}
          >
            <Input
              name="name"
              defaultValue={row?.name}
              required
              maxLength={PLAN_NAME_MAX}
              placeholder="Standard"
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="plan-room-limit"
              label="Лимит номеров"
              required
              error={fieldError(state, "roomLimit", locale)}
            >
              <Input
                name="roomLimit"
                type="number"
                inputMode="numeric"
                defaultValue={row?.roomLimit ?? 50}
                min={PLAN_ROOM_LIMIT_MIN}
                max={PLAN_ROOM_LIMIT_MAX}
                required
              />
            </FormField>
            <FormField
              id="plan-user-limit"
              label="Лимит пользователей"
              required
              error={fieldError(state, "userLimit", locale)}
            >
              <Input
                name="userLimit"
                type="number"
                inputMode="numeric"
                defaultValue={row?.userLimit ?? 10}
                min={PLAN_USER_LIMIT_MIN}
                max={PLAN_USER_LIMIT_MAX}
                required
              />
            </FormField>
          </div>

          <FormField
            id="plan-price"
            label="Ежемесячная стоимость, ₸"
            required
            hint={`Целое число тенге от 0 до ${PLAN_PRICE_MAX.toLocaleString("ru-RU")}.`}
            error={fieldError(state, "monthlyPriceKzt", locale)}
          >
            <Input
              name="monthlyPriceKzt"
              type="number"
              inputMode="numeric"
              defaultValue={row?.monthlyPriceKzt ?? 0}
              min={0}
              max={PLAN_PRICE_MAX}
              required
            />
          </FormField>

          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={row?.isActive ?? true}
              className="h-4 w-4 rounded border-input"
            />
            Активен (доступен для назначения тенантам)
          </label>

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
            <SubmitButton label={mode === "create" ? "Создать" : "Сохранить"} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SubmitButton({ label }: { label: string }): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Сохраняем…" : label}
    </Button>
  );
}
