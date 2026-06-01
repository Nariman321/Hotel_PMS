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
  completeBaseRatePlanStepAction,
  createBaseRatePlanAction,
  type CreateBaseRatePlanActionState,
} from "./base-rate-plan-actions";
import {
  BASE_RATE_PLAN_SPAN_DAYS,
  RATE_PLAN_NAME_MAX,
  localizeBaseRatePlanError,
  type BaseRatePlanField,
} from "./base-rate-plan-validation";

/**
 * Hotel PMS — шаг BASE_RATE_PLAN Onboarding_Wizard (task 9.5, Req 18.12,
 * 18.14, 18.17).
 *
 * Форма базового тарифа: категория, название, дата начала (≤ сегодня),
 * цена за ночь. Диапазон фиксирован — 365 дней от даты начала (сервер
 * вычисляет дату окончания). Кнопка «Продолжить» завершает шаг при
 * наличии ≥1 тарифа.
 */
export interface BaseRatePlanRow {
  readonly id: string;
  readonly name: string;
  readonly roomTypeLabel: string;
  readonly priceLabel: string;
  readonly validFrom: string;
  readonly validTo: string;
}

export interface RoomTypeOption {
  readonly id: string;
  readonly label: string;
}

export interface BaseRatePlanStepProps {
  readonly roomTypeOptions: readonly RoomTypeOption[];
  readonly plans: readonly BaseRatePlanRow[];
  readonly todayIso: string;
  readonly locale: Locale;
  readonly nextHref: string;
}

function fieldError(
  state: CreateBaseRatePlanActionState,
  field: BaseRatePlanField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeBaseRatePlanError(key, locale) : undefined;
}

export function BaseRatePlanStep({
  roomTypeOptions,
  plans,
  todayIso,
  locale,
  nextHref,
}: BaseRatePlanStepProps): JSX.Element {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);

  const [state, formAction] = useFormState<
    CreateBaseRatePlanActionState,
    FormData
  >(async (prev, formData) => {
    const result = await createBaseRatePlanAction(prev, formData);
    if (result?.ok) {
      setFormKey((k) => k + 1);
      router.refresh();
    }
    return result;
  }, undefined);

  const formError =
    state && state.ok === false && state.formError
      ? localizeBaseRatePlanError(state.formError, locale)
      : undefined;

  if (roomTypeOptions.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        Сначала создайте категорию номеров на шаге «Категории номеров».
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="ob-rp-list" className="flex flex-col gap-3">
        <h3 id="ob-rp-list" className="text-sm font-semibold">
          Созданные тарифы ({plans.length})
        </h3>
        {plans.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            Пока нет ни одного тарифа. Добавьте базовый тариф ниже.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {plans.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2"
              >
                <span className="flex flex-col">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.roomTypeLabel} · {p.validFrom} — {p.validTo}
                  </span>
                </span>
                <span className="font-mono text-sm">{p.priceLabel}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="ob-rp-add"
        className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      >
        <h3 id="ob-rp-add" className="text-sm font-semibold">
          Базовый тариф
        </h3>
        <p className="text-xs text-muted-foreground">
          Тариф действует {BASE_RATE_PLAN_SPAN_DAYS} дней от даты начала — дата
          окончания рассчитывается автоматически.
        </p>

        <form action={formAction} className="flex flex-col gap-4" key={formKey}>
          <FormField
            id="ob-rp-type"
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

          <FormField
            id="ob-rp-name"
            label="Название тарифа"
            required
            error={fieldError(state, "name", locale)}
          >
            <Input
              name="name"
              required
              maxLength={RATE_PLAN_NAME_MAX}
              placeholder="Базовый тариф"
              defaultValue="Базовый тариф"
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="ob-rp-from"
              label="Дата начала"
              required
              hint="Не позднее сегодняшней даты."
              error={fieldError(state, "validFrom", locale)}
            >
              <Input
                name="validFrom"
                type="date"
                defaultValue={todayIso}
                max={todayIso}
                required
              />
            </FormField>
            <FormField
              id="ob-rp-price"
              label="Цена за ночь, ₸"
              required
              error={fieldError(state, "pricePerNight", locale)}
            >
              <Input
                name="pricePerNight"
                inputMode="decimal"
                placeholder="15000.00"
                required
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

          <div className="flex justify-end">
            <AddButton />
          </div>
        </form>
      </section>

      <ContinueRow
        canContinue={plans.length > 0}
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
      {pending ? "Создаём…" : "Создать тариф"}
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
      const result = await completeBaseRatePlanStepAction();
      if (result.ok) {
        router.push(nextHref);
        router.refresh();
      } else {
        setError(localizeBaseRatePlanError(result.formError, locale));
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
          Создайте хотя бы один тариф, чтобы продолжить.
        </p>
      ) : null}
    </div>
  );
}
