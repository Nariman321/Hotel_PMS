"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { useFormState, useFormStatus } from "react-dom";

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
  createRatePlanAction,
  deleteRatePlanAction,
  updateRatePlanAction,
  type RatePlanActionState,
} from "./actions";
import {
  localizeRatePlanError,
  RATE_PLAN_NAME_MAX,
  type RatePlanField,
} from "./validation";

/**
 * Hotel PMS — клиентский менеджер Rate_Plan (task 3.6, Req 14.1, 14.5,
 * 14.6, 14.11, 14.15).
 *
 * Таблица тарифов + диалоги create/edit на `useFormState`. Цена
 * отображается уже отформатированной (`priceFormatted` приходит от
 * Server Component через `formatKzt`), а в форме редактируется как
 * «сырое» число (`pricePerNight`, точка-разделитель, без пробелов).
 * Даты — нативный `type="date"` (ISO `YYYY-MM-DD`, ровно то, что ждёт
 * серверная схема).
 */

export interface RatePlanRow {
  readonly id: string;
  readonly name: string;
  readonly roomTypeId: string;
  readonly roomTypeLabel: string;
  readonly validFrom: string;
  readonly validTo: string;
  readonly priceRaw: string;
  readonly priceFormatted: string;
}

export interface RatePlanRoomTypeOption {
  readonly id: string;
  readonly label: string;
}

export interface RatesManagerProps {
  readonly rows: readonly RatePlanRow[];
  readonly roomTypeOptions: readonly RatePlanRoomTypeOption[];
  readonly locale: Locale;
}

function fieldError(
  state: RatePlanActionState,
  field: RatePlanField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeRatePlanError(key, locale) : undefined;
}

export function RatesManager({
  rows,
  roomTypeOptions,
  locale,
}: RatesManagerProps): JSX.Element {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<RatePlanRow | null>(null);
  const noRoomTypes = roomTypeOptions.length === 0;

  return (
    <section aria-labelledby="rates-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="rates-heading"
            className="text-xl font-semibold tracking-tight"
          >
            Тарифы
          </h2>
          <p className="text-sm text-muted-foreground">
            Цена за ночь для категории номеров на заданный период.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} disabled={noRoomTypes}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Добавить тариф
        </Button>
      </div>

      {noRoomTypes ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          Сначала создайте категорию номеров — тариф привязывается к ней.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Пока нет ни одного тарифа.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Название</TableHead>
              <TableHead>Категория</TableHead>
              <TableHead>Период</TableHead>
              <TableHead className="text-right">Цена/ночь</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{row.roomTypeLabel}</TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {row.validFrom} — {row.validTo}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium">
                  {row.priceFormatted}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditing(row)}
                      aria-label={`Редактировать тариф ${row.name}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <DeleteRatePlanButton row={row} locale={locale} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <RatePlanDialog
        mode="create"
        open={createOpen}
        onOpenChange={setCreateOpen}
        roomTypeOptions={roomTypeOptions}
        locale={locale}
      />
      <RatePlanDialog
        mode="edit"
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        row={editing ?? undefined}
        roomTypeOptions={roomTypeOptions}
        locale={locale}
      />
    </section>
  );
}

function DeleteRatePlanButton({
  row,
  locale,
}: {
  row: RatePlanRow;
  locale: Locale;
}): JSX.Element {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        disabled={pending}
        aria-label={`Удалить тариф ${row.name}`}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await deleteRatePlanAction(row.id);
            if (!result.ok) {
              setError(localizeRatePlanError(result.formError, locale));
            }
          });
        }}
      >
        <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
      </Button>
      {error ? (
        <Dialog open onOpenChange={() => setError(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Не удалось удалить</DialogTitle>
              <DialogDescription>{error}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setError(null)}>
                Понятно
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

interface RatePlanDialogProps {
  readonly mode: "create" | "edit";
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly row?: RatePlanRow;
  readonly roomTypeOptions: readonly RatePlanRoomTypeOption[];
  readonly locale: Locale;
}

function RatePlanDialog({
  mode,
  open,
  onOpenChange,
  row,
  roomTypeOptions,
  locale,
}: RatePlanDialogProps): JSX.Element {
  const action =
    mode === "create" ? createRatePlanAction : updateRatePlanAction;
  const [state, formAction] = useFormState<RatePlanActionState, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData);
      if (result?.ok) {
        onOpenChange(false);
      }
      return result;
    },
    undefined,
  );

  const formError =
    state && state.ok === false && state.formError
      ? localizeRatePlanError(state.formError, locale)
      : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Новый тариф" : "Редактирование тарифа"}
          </DialogTitle>
          <DialogDescription>
            Период действует включительно с даты начала по дату окончания (до
            365 дней).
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
            id="rate-name"
            label="Название тарифа"
            required
            hint={`До ${RATE_PLAN_NAME_MAX} символов.`}
            error={fieldError(state, "name", locale)}
          >
            <Input
              name="name"
              defaultValue={row?.name}
              required
              maxLength={RATE_PLAN_NAME_MAX}
              placeholder="Базовый тариф"
            />
          </FormField>

          <FormField
            id="rate-room-type"
            label="Категория"
            required
            error={fieldError(state, "roomTypeId", locale)}
          >
            <NativeSelect
              name="roomTypeId"
              defaultValue={row?.roomTypeId ?? roomTypeOptions[0]?.id ?? ""}
              required
            >
              {roomTypeOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="rate-valid-from"
              label="Дата начала"
              required
              error={fieldError(state, "validFrom", locale)}
            >
              <Input
                name="validFrom"
                type="date"
                defaultValue={row?.validFrom}
                required
              />
            </FormField>
            <FormField
              id="rate-valid-to"
              label="Дата окончания"
              required
              error={fieldError(state, "validTo", locale)}
            >
              <Input
                name="validTo"
                type="date"
                defaultValue={row?.validTo}
                required
              />
            </FormField>
          </div>

          <FormField
            id="rate-price"
            label="Цена за ночь, ₸"
            required
            hint="Например, 25000 или 25000.50 — без пробелов, точка как разделитель."
            error={fieldError(state, "pricePerNight", locale)}
          >
            <Input
              name="pricePerNight"
              inputMode="decimal"
              defaultValue={row?.priceRaw}
              required
              placeholder="25000.00"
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
