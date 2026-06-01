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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { type Locale } from "@hotel-pms/shared";

import {
  createRoomTypeAction,
  deleteRoomTypeAction,
  updateRoomTypeAction,
  type RoomTypeActionState,
} from "./actions";
import {
  localizeRoomTypeError,
  ROOM_TYPE_BED_TYPES,
  ROOM_TYPE_CAPACITY_MAX,
  ROOM_TYPE_CAPACITY_MIN,
  ROOM_TYPE_CODE_MAX,
  type RoomTypeBedType,
  type RoomTypeField,
} from "./validation";

/**
 * Hotel PMS — клиентский менеджер Room_Type (task 3.6, Req 14.1, 14.5,
 * 14.6, 14.11, 14.15).
 *
 * Таблица активных категорий + диалоги create/edit на `useFormState`
 * поверх Server Actions (`createRoomTypeAction`/`updateRoomTypeAction`).
 * Delete вызывается напрямую через `deleteRoomTypeAction` в transition.
 * Ошибки полей и формы рендерятся локализованно (`localizeRoomTypeError`,
 * locale из cookie). На MOBILE таблица скроллится внутри себя.
 */

/** Строка таблицы — то, что Server Component уже выбрал из БД. */
export interface RoomTypeRow {
  readonly id: string;
  readonly code: string;
  readonly displayName: string;
  readonly baseCapacity: number;
  readonly bedType: string;
  readonly names: { ru?: string; kk?: string; en?: string };
  readonly descriptions: { ru?: string; kk?: string; en?: string };
}

export interface RoomTypesManagerProps {
  readonly rows: readonly RoomTypeRow[];
  readonly locale: Locale;
}

const BED_TYPE_LABELS: Record<RoomTypeBedType, string> = {
  SINGLE: "Односпальная",
  DOUBLE: "Двуспальная",
  TWIN: "Две раздельные",
  KING: "King",
  QUEEN: "Queen",
  BUNK: "Двухъярусная",
  SOFA: "Диван",
};

function fieldError(
  state: RoomTypeActionState,
  field: RoomTypeField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeRoomTypeError(key, locale) : undefined;
}

export function RoomTypesManager({
  rows,
  locale,
}: RoomTypesManagerProps): JSX.Element {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<RoomTypeRow | null>(null);

  return (
    <section
      aria-labelledby="room-types-heading"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="room-types-heading"
            className="text-xl font-semibold tracking-tight"
          >
            Категории номеров
          </h2>
          <p className="text-sm text-muted-foreground">
            Типы размещения с базовой вместимостью и типом кровати.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Добавить категорию
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Пока нет ни одной категории номеров. Добавьте первую, чтобы создавать
          номера и тарифы.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Код</TableHead>
              <TableHead>Название</TableHead>
              <TableHead>Вместимость</TableHead>
              <TableHead>Кровать</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-mono text-xs">{row.code}</TableCell>
                <TableCell className="font-medium">{row.displayName}</TableCell>
                <TableCell>{row.baseCapacity}</TableCell>
                <TableCell>
                  <Badge variant="secondary">
                    {BED_TYPE_LABELS[row.bedType as RoomTypeBedType] ??
                      row.bedType}
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditing(row)}
                      aria-label={`Редактировать категорию ${row.displayName}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <DeleteRoomTypeButton row={row} locale={locale} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <RoomTypeDialog
        mode="create"
        open={createOpen}
        onOpenChange={setCreateOpen}
        locale={locale}
      />
      <RoomTypeDialog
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

function DeleteRoomTypeButton({
  row,
  locale,
}: {
  row: RoomTypeRow;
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
        aria-label={`Удалить категорию ${row.displayName}`}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await deleteRoomTypeAction(row.id);
            if (!result.ok) {
              setError(localizeRoomTypeError(result.formError, locale));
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

interface RoomTypeDialogProps {
  readonly mode: "create" | "edit";
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly row?: RoomTypeRow;
  readonly locale: Locale;
}

function RoomTypeDialog({
  mode,
  open,
  onOpenChange,
  row,
  locale,
}: RoomTypeDialogProps): JSX.Element {
  const action =
    mode === "create" ? createRoomTypeAction : updateRoomTypeAction;
  const [state, formAction] = useFormState<RoomTypeActionState, FormData>(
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
      ? localizeRoomTypeError(state.formError, locale)
      : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {mode === "create"
              ? "Новая категория номеров"
              : "Редактирование категории"}
          </DialogTitle>
          <DialogDescription>
            Название на русском обязательно; на казахском и английском — по
            желанию.
          </DialogDescription>
        </DialogHeader>

        {/* key сбрасывает неконтролируемые поля при смене редактируемой строки */}
        <form
          action={formAction}
          className="flex flex-col gap-4"
          key={row?.id ?? "create"}
        >
          {mode === "edit" && row ? (
            <input type="hidden" name="id" value={row.id} />
          ) : null}

          <FormField
            id="rt-code"
            label="Код категории"
            required
            hint={`До ${ROOM_TYPE_CODE_MAX} символов: A–Z, 0–9, подчёркивание.`}
            error={fieldError(state, "code", locale)}
          >
            <Input
              name="code"
              defaultValue={row?.code}
              required
              maxLength={ROOM_TYPE_CODE_MAX}
              placeholder="STD_DBL"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              id="rt-name-ru"
              label="Название (ru)"
              required
              error={fieldError(state, "nameRu", locale)}
            >
              <Input
                name="nameRu"
                defaultValue={row?.names.ru}
                required
                maxLength={100}
              />
            </FormField>
            <FormField
              id="rt-name-kk"
              label="Название (kk)"
              error={fieldError(state, "nameKk", locale)}
            >
              <Input
                name="nameKk"
                defaultValue={row?.names.kk}
                maxLength={100}
              />
            </FormField>
            <FormField
              id="rt-name-en"
              label="Название (en)"
              error={fieldError(state, "nameEn", locale)}
            >
              <Input
                name="nameEn"
                defaultValue={row?.names.en}
                maxLength={100}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="rt-capacity"
              label="Базовая вместимость"
              required
              hint={`От ${ROOM_TYPE_CAPACITY_MIN} до ${ROOM_TYPE_CAPACITY_MAX} гостей.`}
              error={fieldError(state, "baseCapacity", locale)}
            >
              <Input
                name="baseCapacity"
                type="number"
                inputMode="numeric"
                defaultValue={row?.baseCapacity ?? 2}
                min={ROOM_TYPE_CAPACITY_MIN}
                max={ROOM_TYPE_CAPACITY_MAX}
                required
              />
            </FormField>
            <FormField
              id="rt-bed-type"
              label="Тип кровати"
              required
              error={fieldError(state, "bedType", locale)}
            >
              <NativeSelect
                name="bedType"
                defaultValue={row?.bedType ?? "DOUBLE"}
                required
              >
                {ROOM_TYPE_BED_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {BED_TYPE_LABELS[bt]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>

          <FormField
            id="rt-desc-ru"
            label="Описание (ru)"
            error={fieldError(state, "descriptionRu", locale)}
          >
            <Textarea
              name="descriptionRu"
              defaultValue={row?.descriptions.ru}
              maxLength={500}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="rt-desc-kk"
              label="Описание (kk)"
              error={fieldError(state, "descriptionKk", locale)}
            >
              <Textarea
                name="descriptionKk"
                defaultValue={row?.descriptions.kk}
                maxLength={500}
              />
            </FormField>
            <FormField
              id="rt-desc-en"
              label="Описание (en)"
              error={fieldError(state, "descriptionEn", locale)}
            >
              <Textarea
                name="descriptionEn"
                defaultValue={row?.descriptions.en}
                maxLength={500}
              />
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
