"use client";

import { Pencil, Plus, Search, X } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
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
  createGuestAction,
  updateGuestAction,
  type GuestActionState,
} from "./actions";
import { GuestPiiActions } from "./guest-pii-actions";
import { getGuestForEditAction, type GuestEditRecord } from "./read-actions";
import { searchGuestsAction, type GuestSearchResult } from "./search-actions";
import { localizeGuestSearchError } from "./search-validation";
import {
  GUEST_NAME_MAX,
  localizeGuestError,
  type GuestField,
} from "./validation";

/**
 * Hotel PMS — клиентский менеджер Guest (tasks 3.4 + 3.5 UI, task 3.6,
 * Req 7.2, 7.3, 14.1, 14.5, 14.6, 14.11, 14.15).
 *
 * Поиск по ФИО/телефону (`searchGuestsAction`) с пагинацией + диалоги
 * create/edit (`createGuestAction`/`updateGuestAction`). Изначально
 * показывается список последних гостей (приходит пропсом из Server
 * Component); как только пользователь ищет, список заменяется
 * результатами поиска. Все ошибки локализованы по cookie-локали.
 */

export interface GuestRow {
  readonly id: string;
  readonly lastName: string;
  readonly firstName: string;
  readonly middleName: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly dateOfBirth: string | null;
  readonly isAnonymized?: boolean;
}

export interface GuestsManagerProps {
  readonly initialRows: readonly GuestRow[];
  readonly locale: Locale;
  /** HOTEL_OWNER может экспортировать/анонимизировать PII (Req 21.2-21.4). */
  readonly canManagePii?: boolean;
}

const PAGE_SIZE = 20;

function fullName(g: GuestRow): string {
  return [g.lastName, g.firstName, g.middleName].filter(Boolean).join(" ");
}

function fieldError(
  state: GuestActionState,
  field: GuestField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeGuestError(key, locale) : undefined;
}

export function GuestsManager({
  initialRows,
  locale,
  canManagePii = false,
}: GuestsManagerProps): JSX.Element {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<GuestRow | null>(null);

  // Состояние поиска. `rows === null` означает «показываем initialRows».
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<readonly GuestSearchResult[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const runSearch = (q: string, nextPage: number): void => {
    setSearchError(null);
    startTransition(async () => {
      const result = await searchGuestsAction({
        query: q,
        page: nextPage,
        pageSize: PAGE_SIZE,
      });
      if (result.ok) {
        setRows(result.items);
        setTotal(result.total);
        setPageCount(result.pageCount);
        setPage(result.page);
      } else {
        setSearchError(localizeGuestSearchError(result.error, locale));
        setRows([]);
        setTotal(0);
        setPageCount(0);
      }
    });
  };

  const onSubmitSearch = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      clearSearch();
      return;
    }
    runSearch(trimmed, 1);
  };

  const clearSearch = (): void => {
    setQuery("");
    setRows(null);
    setTotal(0);
    setPageCount(0);
    setPage(1);
    setSearchError(null);
  };

  const displayed: readonly GuestRow[] = rows ?? initialRows;
  const isSearching = rows !== null;

  return (
    <section aria-labelledby="guests-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="guests-heading"
            className="text-xl font-semibold tracking-tight"
          >
            Гости
          </h2>
          <p className="text-sm text-muted-foreground">
            Единая карточка гостя: поиск по ФИО или телефону, создание и
            редактирование.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Добавить гостя
        </Button>
      </div>

      <form
        onSubmit={onSubmitSearch}
        role="search"
        className="flex flex-wrap items-end gap-2"
      >
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          <label htmlFor="guest-search" className="text-sm font-medium">
            Поиск гостя
          </label>
          <Input
            id="guest-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Фамилия, имя или телефон"
            autoComplete="off"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={pending}>
          <Search className="h-4 w-4" aria-hidden="true" />
          Найти
        </Button>
        {isSearching ? (
          <Button type="button" variant="ghost" onClick={clearSearch}>
            <X className="h-4 w-4" aria-hidden="true" />
            Сбросить
          </Button>
        ) : null}
      </form>

      {searchError ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {searchError}
        </p>
      ) : null}

      {isSearching ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {pending
            ? "Идёт поиск…"
            : `Найдено: ${total}. Страница ${page} из ${Math.max(pageCount, 1)}.`}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Последние добавленные гости. Используйте поиск, чтобы найти
          конкретного гостя.
        </p>
      )}

      {displayed.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          {isSearching ? "Ничего не найдено." : "Пока нет ни одного гостя."}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ФИО</TableHead>
              <TableHead>Телефон</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Дата рождения</TableHead>
              <TableHead className="text-right">Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {displayed.map((g) => (
              <TableRow key={g.id}>
                <TableCell className="font-medium">{fullName(g)}</TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs">
                  {g.phone ?? "—"}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {g.email ?? "—"}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                  {g.dateOfBirth ?? "—"}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setEditing(g)}
                      aria-label={`Редактировать гостя ${fullName(g)}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {canManagePii ? (
                      <GuestPiiActions
                        guestId={g.id}
                        guestName={fullName(g)}
                        isAnonymized={g.isAnonymized ?? false}
                      />
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {isSearching && pageCount > 1 ? (
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={pending || page <= 1}
            onClick={() => runSearch(query.trim(), page - 1)}
          >
            Назад
          </Button>
          <span className="text-sm text-muted-foreground">
            {page} / {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pending || page >= pageCount}
            onClick={() => runSearch(query.trim(), page + 1)}
          >
            Вперёд
          </Button>
        </div>
      ) : null}

      <GuestDialog
        mode="create"
        open={createOpen}
        onOpenChange={setCreateOpen}
        locale={locale}
      />
      <GuestDialog
        mode="edit"
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        editingId={editing?.id}
        locale={locale}
      />
    </section>
  );
}

interface GuestDialogProps {
  readonly mode: "create" | "edit";
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly editingId?: string;
  readonly locale: Locale;
}

function GuestDialog({
  mode,
  open,
  onOpenChange,
  editingId,
  locale,
}: GuestDialogProps): JSX.Element {
  const action = mode === "create" ? createGuestAction : updateGuestAction;
  const [state, formAction] = useFormState<GuestActionState, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData);
      if (result?.ok) {
        onOpenChange(false);
      }
      return result;
    },
    undefined,
  );

  // В режиме edit подгружаем ПОЛНУЮ карточку (включая документ/
  // гражданство, которых нет в строках поиска) — иначе сохранение
  // затёрло бы эти поля. Пока грузим — показываем индикатор.
  const [record, setRecord] = useState<GuestEditRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (mode !== "edit" || !open || !editingId) {
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(false);
    setRecord(null);
    void getGuestForEditAction(editingId).then((result) => {
      if (!active) return;
      if (result.ok) {
        setRecord(result.guest);
      } else {
        setLoadError(true);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [mode, open, editingId]);

  const row = mode === "edit" ? record : null;

  const formError =
    state && state.ok === false && state.formError
      ? localizeGuestError(state.formError, locale)
      : undefined;

  // formKey пересоздаёт неконтролируемые поля, когда подгрузилась
  // карточка (edit) или открылся диалог создания.
  const formKey = mode === "edit" ? (record?.id ?? "loading") : "create";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? "Новый гость" : "Редактирование гостя"}
          </DialogTitle>
          <DialogDescription>
            Обязательны фамилия и имя. Телефон в формате +7…, email и дата
            рождения — по желанию.
          </DialogDescription>
        </DialogHeader>

        {mode === "edit" && loading ? (
          <p
            className="py-8 text-center text-sm text-muted-foreground"
            aria-live="polite"
          >
            Загружаем карточку гостя…
          </p>
        ) : mode === "edit" && loadError ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {localizeGuestError("errors.guest.notFound", locale)}
          </p>
        ) : (
          <form
            action={formAction}
            className="flex flex-col gap-4"
            key={formKey}
          >
            {mode === "edit" && row ? (
              <input type="hidden" name="id" value={row.id} />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                id="guest-last-name"
                label="Фамилия"
                required
                error={fieldError(state, "lastName", locale)}
              >
                <Input
                  name="lastName"
                  defaultValue={row?.lastName}
                  required
                  maxLength={GUEST_NAME_MAX}
                />
              </FormField>
              <FormField
                id="guest-first-name"
                label="Имя"
                required
                error={fieldError(state, "firstName", locale)}
              >
                <Input
                  name="firstName"
                  defaultValue={row?.firstName}
                  required
                  maxLength={GUEST_NAME_MAX}
                />
              </FormField>
              <FormField
                id="guest-middle-name"
                label="Отчество"
                error={fieldError(state, "middleName", locale)}
              >
                <Input
                  name="middleName"
                  defaultValue={row?.middleName ?? undefined}
                  maxLength={GUEST_NAME_MAX}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="guest-phone"
                label="Телефон"
                hint="Формат E.164, например +77001234567."
                error={fieldError(state, "phone", locale)}
              >
                <Input
                  name="phone"
                  type="tel"
                  defaultValue={row?.phone ?? undefined}
                  placeholder="+77001234567"
                />
              </FormField>
              <FormField
                id="guest-email"
                label="Email"
                error={fieldError(state, "email", locale)}
              >
                <Input
                  name="email"
                  type="email"
                  defaultValue={row?.email ?? undefined}
                  maxLength={254}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="guest-dob"
                label="Дата рождения"
                error={fieldError(state, "dateOfBirth", locale)}
              >
                <Input
                  name="dateOfBirth"
                  type="date"
                  defaultValue={row?.dateOfBirth ?? undefined}
                />
              </FormField>
              <FormField
                id="guest-document-type"
                label="Тип документа"
                error={fieldError(state, "documentType", locale)}
              >
                <Input
                  name="documentType"
                  defaultValue={row?.documentType ?? undefined}
                  maxLength={32}
                  placeholder="PASSPORT"
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="guest-document-number"
                label="Серия и номер документа"
                error={fieldError(state, "documentNumber", locale)}
              >
                <Input
                  name="documentNumber"
                  defaultValue={row?.documentNumber ?? undefined}
                  maxLength={32}
                />
              </FormField>
              <FormField
                id="guest-citizenship"
                label="Гражданство"
                error={fieldError(state, "citizenship", locale)}
              >
                <Input
                  name="citizenship"
                  defaultValue={row?.citizenship ?? undefined}
                  maxLength={80}
                  placeholder="Kazakhstan"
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
              <SubmitButton
                label={mode === "create" ? "Создать" : "Сохранить"}
              />
            </DialogFooter>
          </form>
        )}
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
