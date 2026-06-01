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
import { Textarea } from "@/components/ui/textarea";
import { type Locale } from "@hotel-pms/shared";

import {
  addRoomTypeAction,
  completeRoomTypesStepAction,
  type AddRoomTypeActionState,
} from "./room-types-actions";
import {
  ROOM_TYPE_BED_TYPES,
  ROOM_TYPE_CAPACITY_MAX,
  ROOM_TYPE_CAPACITY_MIN,
  ROOM_TYPE_CODE_MAX,
  ROOM_TYPE_NAME_MAX,
  localizeOnboardingRoomTypeError,
  type OnboardingRoomTypeField,
  type RoomTypeBedType,
} from "./room-types-validation";

/**
 * Hotel PMS — шаг ROOM_TYPES Onboarding_Wizard (task 9.3, Req 18.7,
 * 18.14, 18.17).
 *
 * Список уже созданных категорий + форма добавления одной категории с
 * названием на ОДНОМ языке (Req 18.7). Кнопка «Продолжить» завершает шаг
 * (требует ≥1 категории) и ведёт к следующему шагу (Req 18.14).
 */
export interface RoomTypeListItem {
  readonly id: string;
  readonly code: string;
  readonly displayName: string;
  readonly baseCapacity: number;
  readonly bedType: string;
}

export interface RoomTypesStepProps {
  readonly items: readonly RoomTypeListItem[];
  readonly locale: Locale;
  readonly nextHref: string;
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

const LOCALE_LABELS: Record<Locale, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
};

function fieldError(
  state: AddRoomTypeActionState,
  field: OnboardingRoomTypeField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeOnboardingRoomTypeError(key, locale) : undefined;
}

export function RoomTypesStep({
  items,
  locale,
  nextHref,
}: RoomTypesStepProps): JSX.Element {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);

  const [state, formAction] = useFormState<AddRoomTypeActionState, FormData>(
    async (prev, formData) => {
      const result = await addRoomTypeAction(prev, formData);
      if (result?.ok) {
        // Сброс полей формы и обновление списка категорий.
        setFormKey((k) => k + 1);
        router.refresh();
      }
      return result;
    },
    undefined,
  );

  const formError =
    state && state.ok === false && state.formError
      ? localizeOnboardingRoomTypeError(state.formError, locale)
      : undefined;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="ob-rt-list" className="flex flex-col gap-3">
        <h3 id="ob-rt-list" className="text-sm font-semibold">
          Созданные категории ({items.length})
        </h3>
        {items.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            Пока нет ни одной категории. Добавьте первую ниже.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((it) => (
              <li
                key={it.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
              >
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">
                    {it.code}
                  </span>
                  <span className="font-medium">{it.displayName}</span>
                </span>
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant="secondary">
                    {BED_TYPE_LABELS[it.bedType as RoomTypeBedType] ??
                      it.bedType}
                  </Badge>
                  <span>до {it.baseCapacity} гостей</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="ob-rt-add"
        className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      >
        <h3 id="ob-rt-add" className="text-sm font-semibold">
          Новая категория
        </h3>
        <p className="text-xs text-muted-foreground">
          Достаточно указать название на одном языке — остальные можно добавить
          позже в разделе «Номера».
        </p>

        <form action={formAction} className="flex flex-col gap-4" key={formKey}>
          <FormField
            id="ob-rt-code"
            label="Код категории"
            required
            hint={`До ${ROOM_TYPE_CODE_MAX} символов: A–Z, 0–9, подчёркивание.`}
            error={fieldError(state, "code", locale)}
          >
            <Input
              name="code"
              required
              maxLength={ROOM_TYPE_CODE_MAX}
              placeholder="STD_DBL"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              id="ob-rt-name-locale"
              label="Язык названия"
              required
              error={fieldError(state, "nameLocale", locale)}
            >
              <NativeSelect name="nameLocale" defaultValue={locale} required>
                {(Object.keys(LOCALE_LABELS) as Locale[]).map((loc) => (
                  <option key={loc} value={loc}>
                    {LOCALE_LABELS[loc]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField
              id="ob-rt-name"
              label="Название"
              required
              className="sm:col-span-2"
              error={fieldError(state, "name", locale)}
            >
              <Input
                name="name"
                required
                maxLength={ROOM_TYPE_NAME_MAX}
                placeholder="Стандарт двухместный"
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="ob-rt-capacity"
              label="Базовая вместимость"
              required
              hint={`От ${ROOM_TYPE_CAPACITY_MIN} до ${ROOM_TYPE_CAPACITY_MAX} гостей.`}
              error={fieldError(state, "baseCapacity", locale)}
            >
              <Input
                name="baseCapacity"
                type="number"
                inputMode="numeric"
                defaultValue={2}
                min={ROOM_TYPE_CAPACITY_MIN}
                max={ROOM_TYPE_CAPACITY_MAX}
                required
              />
            </FormField>
            <FormField
              id="ob-rt-bed"
              label="Тип кровати"
              required
              error={fieldError(state, "bedType", locale)}
            >
              <NativeSelect name="bedType" defaultValue="DOUBLE" required>
                {ROOM_TYPE_BED_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {BED_TYPE_LABELS[bt]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>

          <FormField
            id="ob-rt-description"
            label="Описание (необязательно)"
            error={fieldError(state, "description", locale)}
          >
            <Textarea name="description" maxLength={500} />
          </FormField>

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

      <ContinueRow
        canContinue={items.length > 0}
        locale={locale}
        nextHref={nextHref}
      />
    </div>
  );
}

function AddButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" disabled={pending}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      {pending ? "Добавляем…" : "Добавить категорию"}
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
      const result = await completeRoomTypesStepAction();
      if (result.ok) {
        router.push(nextHref);
        router.refresh();
      } else {
        setError(localizeOnboardingRoomTypeError(result.formError, locale));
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
          Добавьте хотя бы одну категорию, чтобы продолжить.
        </p>
      ) : null}
    </div>
  );
}
