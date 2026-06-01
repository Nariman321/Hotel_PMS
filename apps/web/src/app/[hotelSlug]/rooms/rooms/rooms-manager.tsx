"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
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
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type HousekeepingStatus, type Locale } from "@hotel-pms/shared";

import {
  createRoomAction,
  deleteRoomAction,
  updateRoomAction,
  type RoomActionState,
} from "./actions";
import {
  localizeRoomError,
  ROOM_FLOOR_MAX,
  ROOM_FLOOR_MIN,
  ROOM_NUMBER_MAX,
  type RoomField,
} from "./validation";

/**
 * Hotel PMS — клиентский менеджер Room (task 3.6, Req 14.1, 14.5, 14.6,
 * 14.11, 14.15).
 *
 * Таблица активных номеров + диалоги create/edit на `useFormState`.
 * Категория выбирается из списка активных Room_Type (приходит пропсом
 * из Server Component). Если категорий нет — создание Room блокируется
 * с подсказкой. Housekeeping_Status показывается бейджем (read-only;
 * переходы статусов — фаза 7).
 */

export interface RoomRow {
  readonly id: string;
  readonly number: string;
  readonly roomTypeId: string;
  readonly roomTypeLabel: string;
  readonly floor: number;
  readonly housekeepingStatus: HousekeepingStatus;
}

export interface RoomTypeOption {
  readonly id: string;
  readonly label: string;
}

export interface RoomsManagerProps {
  readonly rows: readonly RoomRow[];
  readonly roomTypeOptions: readonly RoomTypeOption[];
  readonly locale: Locale;
}

const HOUSEKEEPING_LABELS: Record<HousekeepingStatus, string> = {
  CLEAN: "Чистый",
  DIRTY: "Грязный",
  INSPECTED: "Проверен",
  OUT_OF_ORDER: "Не в строю",
};

const HOUSEKEEPING_VARIANTS: Record<
  HousekeepingStatus,
  "success" | "warning" | "secondary" | "destructive"
> = {
  CLEAN: "success",
  DIRTY: "warning",
  INSPECTED: "secondary",
  OUT_OF_ORDER: "destructive",
};

function fieldError(
  state: RoomActionState,
  field: RoomField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeRoomError(key, locale) : undefined;
}

export function RoomsManager({
  rows,
  roomTypeOptions,
  locale,
}: RoomsManagerProps): JSX.Element {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<RoomRow | null>(null);
  const noRoomTypes = roomTypeOptions.length === 0;

  return (
    <section aria-labelledby="rooms-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="rooms-heading"
            className="text-xl font-semibold tracking-tight"
          >
            Номерной фонд
          </h2>
          <p className="text-sm text-muted-foreground">
            Физические номера отеля, их категория, этаж и статус уборки.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} disabled={noRoomTypes}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Добавить номер
        </Button>
      </div>

      {noRoomTypes ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          Сначала создайте хотя бы одну категорию номеров — без неё номер
          добавить нельзя.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Пока нет ни одного номера.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Номер</TableHead>
              <TableHead>Категория</TableHead>
              <TableHead>Этаж</TableHead>
              <TableHead>Уборка</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium">{row.number}</TableCell>
                <TableCell>{row.roomTypeLabel}</TableCell>
                <TableCell>{row.floor}</TableCell>
                <TableCell>
                  <Badge
                    variant={HOUSEKEEPING_VARIANTS[row.housekeepingStatus]}
                  >
                    {HOUSEKEEPING_LABELS[row.housekeepingStatus]}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditing(row)}
                      aria-label={`Редактировать номер ${row.number}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <DeleteRoomButton row={row} locale={locale} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <RoomDialog
        mode="create"
        open={createOpen}
        onOpenChange={setCreateOpen}
        roomTypeOptions={roomTypeOptions}
        locale={locale}
      />
      <RoomDialog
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

function DeleteRoomButton({
  row,
  locale,
}: {
  row: RoomRow;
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
        aria-label={`Удалить номер ${row.number}`}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await deleteRoomAction(row.id);
            if (!result.ok) {
              setError(localizeRoomError(result.formError, locale));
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

interface RoomDialogProps {
  readonly mode: "create" | "edit";
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly row?: RoomRow;
  readonly roomTypeOptions: readonly RoomTypeOption[];
  readonly locale: Locale;
}

function RoomDialog({
  mode,
  open,
  onOpenChange,
  row,
  roomTypeOptions,
  locale,
}: RoomDialogProps): JSX.Element {
  const action = mode === "create" ? createRoomAction : updateRoomAction;
  const [state, formAction] = useFormState<RoomActionState, FormData>(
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
      ? localizeRoomError(state.formError, locale)
      : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Новый номер" : "Редактирование номера"}
          </DialogTitle>
          <DialogDescription>
            Статус уборки нового номера всегда «Чистый»; менять его можно в
            модуле housekeeping.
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
            id="room-number"
            label="Номер комнаты"
            required
            hint={`До ${ROOM_NUMBER_MAX} символов, например 101 или B-204.`}
            error={fieldError(state, "number", locale)}
          >
            <Input
              name="number"
              defaultValue={row?.number}
              required
              maxLength={ROOM_NUMBER_MAX}
              placeholder="101"
            />
          </FormField>

          <FormField
            id="room-type-id"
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

          <FormField
            id="room-floor"
            label="Этаж"
            required
            hint={`Целое число от ${ROOM_FLOOR_MIN} до ${ROOM_FLOOR_MAX}.`}
            error={fieldError(state, "floor", locale)}
          >
            <Input
              name="floor"
              type="number"
              inputMode="numeric"
              defaultValue={row?.floor ?? 1}
              min={ROOM_FLOOR_MIN}
              max={ROOM_FLOOR_MAX}
              required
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
