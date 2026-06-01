"use client";

import { useRouter } from "next/navigation";
import { useFormState, useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { type Locale } from "@hotel-pms/shared";

import {
  saveHotelProfileAction,
  type HotelProfileActionState,
} from "./hotel-profile-actions";
import {
  HOTEL_NAME_MAX,
  HOTEL_NAME_MIN,
  KZ_TIMEZONES,
  TENANT_CURRENCY,
  localizeHotelProfileError,
  type HotelProfileField,
} from "./hotel-profile-validation";

/**
 * Hotel PMS — форма шага HOTEL_PROFILE (task 9.2, Req 18.5, 18.6, 18.17).
 *
 * Client Component на `useFormState` поверх `saveHotelProfileAction`.
 * При успехе переходит к следующему шагу визарда (`onCompleted`) —
 * родитель передаёт ссылку на первый незавершённый шаг (Req 18.14).
 * Валюта KZT — read-only (Req 18.5): отображается отключённым полем,
 * на сервер не отправляется и сервером навязывается.
 *
 * Доступность (Req 18.17): поля через `FormField` (label + aria), ошибки
 * с `role="alert"`, нативный `<select>` для языка/таймзоны (клавиатура из
 * коробки), touch-target кнопки ≥44px.
 */
export interface HotelProfileFormProps {
  readonly defaults: {
    readonly name: string;
    readonly timezone: string;
    readonly defaultLocale: Locale;
  };
  readonly locale: Locale;
  /** Куда перейти после успешного сохранения (следующий шаг/дашборд). */
  readonly nextHref: string;
}

const LOCALE_LABELS: Record<Locale, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
};

function fieldError(
  state: HotelProfileActionState,
  field: HotelProfileField,
  locale: Locale,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeHotelProfileError(key, locale) : undefined;
}

export function HotelProfileForm({
  defaults,
  locale,
  nextHref,
}: HotelProfileFormProps): JSX.Element {
  const router = useRouter();
  const [state, formAction] = useFormState<HotelProfileActionState, FormData>(
    async (prev, formData) => {
      const result = await saveHotelProfileAction(prev, formData);
      if (result?.ok) {
        router.push(nextHref);
        router.refresh();
      }
      return result;
    },
    undefined,
  );

  const formError =
    state && state.ok === false && state.formError
      ? localizeHotelProfileError(state.formError, locale)
      : undefined;

  // Список таймзон: курируемый KZ-набор + текущее значение тенанта,
  // если оно вне набора (чтобы не потерять ранее выбранную зону).
  const tzOptions = KZ_TIMEZONES.includes(
    defaults.timezone as (typeof KZ_TIMEZONES)[number],
  )
    ? KZ_TIMEZONES
    : ([defaults.timezone, ...KZ_TIMEZONES] as readonly string[]);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <FormField
        id="hp-name"
        label="Название отеля"
        required
        hint={`От ${HOTEL_NAME_MIN} до ${HOTEL_NAME_MAX} символов.`}
        error={fieldError(state, "name", locale)}
      >
        <Input
          name="name"
          defaultValue={defaults.name}
          required
          minLength={HOTEL_NAME_MIN}
          maxLength={HOTEL_NAME_MAX}
          autoComplete="organization"
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="hp-timezone"
          label="Часовой пояс"
          required
          hint="По умолчанию Asia/Almaty (UTC+5)."
          error={fieldError(state, "timezone", locale)}
        >
          <NativeSelect
            name="timezone"
            defaultValue={defaults.timezone}
            required
          >
            {tzOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </NativeSelect>
        </FormField>

        <FormField
          id="hp-locale"
          label="Язык по умолчанию"
          required
          error={fieldError(state, "defaultLocale", locale)}
        >
          <NativeSelect
            name="defaultLocale"
            defaultValue={defaults.defaultLocale}
            required
          >
            {(Object.keys(LOCALE_LABELS) as Locale[]).map((loc) => (
              <option key={loc} value={loc}>
                {LOCALE_LABELS[loc]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>

      <FormField
        id="hp-currency"
        label="Валюта"
        hint="В текущей версии доступна только KZT (тенге)."
      >
        {/* Read-only (Req 18.5): не отправляется на сервер (нет name),
            значение навязывает сервер. disabled-поле для наглядности. */}
        <Input id="hp-currency" value={TENANT_CURRENCY} disabled readOnly />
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
        <SubmitButton />
      </div>
    </form>
  );
}

function SubmitButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="touch" disabled={pending}>
      {pending ? "Сохраняем…" : "Сохранить и продолжить"}
    </Button>
  );
}
