"use client";

import { cloneElement, isValidElement, type ReactNode } from "react";
import { useFormState, useFormStatus } from "react-dom";

import {
  HOTEL_NAME_MAX,
  HOTEL_NAME_MIN,
  PASSWORD_MAX,
  PASSWORD_MIN,
  localizeRegistrationError,
  type RegisterTenantField,
} from "./validation";
import { registerTenantAction, type RegisterTenantState } from "./actions";

/**
 * Hotel PMS — клиентская форма `/register-tenant` (task 2.8).
 *
 * Использует React 18 `useFormState` поверх Server Action
 * `registerTenantAction`: ошибки приходят сериализованным набором
 * `fieldErrors` + опциональным `formError`, и UI рендерит их как
 * локализованные сообщения через `localizeRegistrationError`.
 *
 * Req 1.5/1.6: `hotelSlug` дополнительно валидируется на клиенте через
 * нативный `pattern` (regex Req 1.5) и `minLength`/`maxLength` —
 * это даёт мгновенный фидбек ещё до submit'а. Серверная валидация
 * остаётся источником правды (zod в `actions.ts`); клиентский pattern —
 * только UX-улучшение, его обходимость не влияет на безопасность.
 *
 * Req 11.1: длины полей и `type="email"` зеркалируют zod-схему. Поля
 * `required`, окончательный вердикт — за сервером (как и в `/login`).
 *
 * Локализация. Полноценный next-intl приходит в task 12.8; сейчас
 * рендерим резерв на ru через `localizeRegistrationError(key, "ru")`.
 * Лейблы и плейсхолдеры на ru — это страница регистрации, она
 * отображается до выбора локали пользователя (Req 12.6: переключатель
 * языка на неаутентифицированных экранах появится в task 2.10).
 */

const initialState: RegisterTenantState = undefined;

/**
 * Клиентский regex Req 1.5 для атрибута `pattern`. Точная копия
 * `hotelSlugSchema` из `@hotel-pms/shared` — это намеренно: серверная
 * проверка уже импортирует тот же regex через zod, а клиент использует
 * нативный HTML-механизм без рантайм-валидатора.
 */
const HOTEL_SLUG_PATTERN = "[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?";

const inputClasses =
  "rounded border border-neutral-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-neutral-700 dark:bg-neutral-900";

/**
 * Возвращает локализованное сообщение об ошибке для поля или `undefined`,
 * если ошибки нет.
 */
function fieldError(
  state: RegisterTenantState,
  field: RegisterTenantField,
): string | undefined {
  if (!state || state.ok !== false) {
    return undefined;
  }
  const key = state.fieldErrors[field];
  return key ? localizeRegistrationError(key, "ru") : undefined;
}

export function RegisterTenantForm(): JSX.Element {
  const [state, formAction] = useFormState(registerTenantAction, initialState);

  const formError =
    state && state.ok === false && state.formError
      ? localizeRegistrationError(state.formError, "ru")
      : undefined;

  return (
    <form action={formAction} className="flex w-full flex-col gap-4">
      <Field
        id="hotelName"
        label="Название отеля"
        hint={`От ${HOTEL_NAME_MIN} до ${HOTEL_NAME_MAX} символов.`}
        error={fieldError(state, "hotelName")}
      >
        <input
          id="hotelName"
          type="text"
          name="hotelName"
          autoComplete="organization"
          required
          minLength={HOTEL_NAME_MIN}
          maxLength={HOTEL_NAME_MAX}
          className={inputClasses}
        />
      </Field>

      <Field
        id="hotelSlug"
        label="Slug отеля в URL"
        hint="3–40 символов: только нижний регистр a–z, цифры 0–9 и дефис. Без дефиса в начале и в конце."
        error={fieldError(state, "hotelSlug")}
      >
        <input
          id="hotelSlug"
          type="text"
          name="hotelSlug"
          autoComplete="off"
          required
          minLength={3}
          maxLength={40}
          pattern={HOTEL_SLUG_PATTERN}
          inputMode="text"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="grand-almaty"
          className={inputClasses}
        />
      </Field>

      <Field
        id="ownerEmail"
        label="Email владельца"
        hint="Используется для входа в систему."
        error={fieldError(state, "ownerEmail")}
      >
        <input
          id="ownerEmail"
          type="email"
          name="ownerEmail"
          autoComplete="email"
          required
          maxLength={254}
          className={inputClasses}
        />
      </Field>

      <Field
        id="ownerPassword"
        label="Пароль"
        hint={`От ${PASSWORD_MIN} до ${PASSWORD_MAX} символов.`}
        error={fieldError(state, "ownerPassword")}
      >
        <input
          id="ownerPassword"
          type="password"
          name="ownerPassword"
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          className={inputClasses}
        />
      </Field>

      {formError ? (
        <p
          role="alert"
          aria-live="polite"
          className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {formError}
        </p>
      ) : null}

      <SubmitButton />
    </form>
  );
}

interface FieldProps {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly children: ReactNode;
}

/**
 * Тонкая обёртка над лейблом, инпутом, подсказкой и сообщением об
 * ошибке. Связывает их через `aria-describedby` и проставляет
 * `aria-invalid` (WCAG 2.1 AA, Req 14.10–14.12). Аккуратно
 * `cloneElement` гарантирует, что вызывающий код не дублирует ARIA.
 */
function Field({ id, label, hint, error, children }: FieldProps): JSX.Element {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter((v): v is string => Boolean(v))
    .join(" ");

  // `cloneElement` безопасно расширяет единственный input-ребёнок,
  // полученный от вызывающего JSX. Если ребёнок не валидный React-элемент
  // (например, текстовый узел в результате будущего рефакторинга) —
  // рендерим как есть, без ARIA-атрибутов: лучше потерять подсказку,
  // чем уронить весь компонент.
  const enhanced =
    isValidElement(children) && describedBy.length > 0
      ? cloneElement(
          children as React.ReactElement<{
            "aria-describedby"?: string;
            "aria-invalid"?: boolean;
          }>,
          {
            "aria-describedby": describedBy,
            "aria-invalid": error ? true : undefined,
          },
        )
      : children;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {enhanced}
      {hint ? (
        <p
          id={`${id}-hint`}
          className="text-xs text-neutral-600 dark:text-neutral-400"
        >
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SubmitButton(): JSX.Element {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "Создаём…" : "Создать отель"}
    </button>
  );
}
