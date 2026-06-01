"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useFormState, useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { type Locale } from "@hotel-pms/shared";

import {
  bulkCreateRoomsAction,
  completeRoomsStepAction,
  type BulkCreateRoomsActionState,
} from "./rooms-actions";
import {
  ROOM_FLOOR_MAX,
  ROOM_FLOOR_MIN,
  ROOM_RANGE_MAX,
  localizeBulkRoomsError,
  type BulkRoomsField,
} from "./rooms-validation";

/**
 * Hotel PMS — шаг ROOMS Onboarding_Wizard (task 9.4, Req 18.8–18.11,
 * 18.14, 18.17).
 *
 * Форма массового создания: категория, диапазон номеров (≤200), этаж.
 * Создание идёт одной транзакцией на сервере; при конфликте номеров
 * сервер возвращает перечень конфликтов (Req 18.10). Кнопка «Продолжить»
 * завершает шаг при наличии ≥1 номера (Req 18.11).
 */
export interface RoomTypeOption {
  readonly id: string;
  readonly label: string;
}

export interface RoomsStepProps {
  readonly roomTypeOptions: readonly RoomTypeOption[];
  readonly roomCount: number;
  readonly locale: Locale;
  readonly nextHref: string;
}

function fieldError(
  state: BulkCreateRoomsActionState,
  field: BulkRoomsField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeBulkRoomsError(key, locale) : undefined;
}

export function RoomsStep({
  roomTypeOptions,
  roomCount,
  locale,
  nextHref,
}: RoomsStepProps): JSX.Element {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const [created, setCreated] = useState<number | null>(null);

  const [state, formAction] = useFormState<
    BulkCreateRoomsActionState,
    FormData
  >(async (prev, formData) => {
    const result = await bulkCreateRoomsAction(prev, formData);
    if (result?.ok) {
      setCreated(result.created);
      setFormKey((k) => k + 1);
      router.refresh();
    }
    return result;
  }, undefined);

  const formError =
    state && state.ok === false && state.formError
      ? localizeBulkRoomsError(state.formError, locale)
      : undefined;
  const conflicts = state && state.ok === false ? (state.conflicts ?? []) : [];

  if (roomTypeOptions.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        Сначала создайте хотя бы одну категорию номеров на предыдущем шаге.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        Всего номеров создано: {roomCount}.
      </p>

      <section
        aria-labelledby="ob-rooms-add"
        className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      >
        <h3 id="ob-rooms-add" className="text-sm font-semibold">
          Массовое создание номеров
        </h3>

        <form action={formAction} className="flex flex-col gap-4" key={formKey}>
          <FormField
            id="ob-rooms-type"
            label="Категория номера"
            required
            error={fieldError(state, "roomTypeId", locale)}
          >
            <NativeSelect name="roomTypeId" required defaultValue="">
              <option value="" disabled>
                Выберите категорию
              </option>
              {roomTypeOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              id="ob-rooms-start"
              label="Номер с"
              required
              error={fieldError(state, "rangeStart", locale)}
            >
              <Input
                name="rangeStart"
                type="number"
                inputMode="numeric"
                defaultValue={101}
                required
              />
            </FormField>
            <FormField
              id="ob-rooms-end"
              label="Номер по"
              required
              hint={`Не более ${ROOM_RANGE_MAX} за раз.`}
              error={fieldError(state, "rangeEnd", locale)}
            >
              <Input
                name="rangeEnd"
                type="number"
                inputMode="numeric"
                defaultValue={120}
                required
              />
            </FormField>
            <FormField
              id="ob-rooms-floor"
              label="Этаж"
              required
              hint={`От ${ROOM_FLOOR_MIN} до ${ROOM_FLOOR_MAX}.`}
              error={fieldError(state, "floor", locale)}
            >
              <Input
                name="floor"
                type="number"
                inputMode="numeric"
                defaultValue={1}
                min={ROOM_FLOOR_MIN}
                max={ROOM_FLOOR_MAX}
                required
              />
            </FormField>
          </div>

          {formError ? (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <p>{formError}</p>
              {conflicts.length > 0 ? (
                <p className="mt-1 font-mono text-xs">
                  Конфликтующие номера: {conflicts.join(", ")}
                </p>
              ) : null}
            </div>
          ) : null}

          {created !== null ? (
            <p className="text-sm text-emerald-600 dark:text-emerald-400">
              Создано номеров: {created}.
            </p>
          ) : null}

          <div className="flex justify-end">
            <CreateButton />
          </div>
        </form>
      </section>

      <ContinueRow
        canContinue={roomCount > 0}
        locale={locale}
        nextHref={nextHref}
      />
    </div>
  );
}

function CreateButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" disabled={pending}>
      {pending ? "Создаём…" : "Создать номера"}
    </Button>
  );
}

function ContinueRow({
  canContinue,
  locale,
  nextHref,
}: {
  canContinue: boolean;
  locale: Locale;
  nextHref: string;
}): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onContinue = (): void => {
    setError(null);
    startTransition(async () => {
      const result = await completeRoomsStepAction();
      if (result.ok) {
        router.push(nextHref);
        router.refresh();
      } else {
        setError(localizeBulkRoomsError(result.formError, locale));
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
          onClick={onContinue}
          disabled={pending || !canContinue}
        >
          {pending ? "Сохраняем…" : "Продолжить"}
        </Button>
      </div>
      {!canContinue ? (
        <p className="text-right text-xs text-muted-foreground">
          Создайте хотя бы один номер, чтобы продолжить.
        </p>
      ) : null}
    </div>
  );
}
