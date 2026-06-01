"use client";

import { cloneElement, isValidElement, type ReactNode } from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";

/**
 * Hotel PMS — FormField (task 3.6, Req 14.11, 14.12, 14.15).
 *
 * Связывает Label, контрол, подсказку и сообщение об ошибке через
 * `aria-describedby`/`aria-invalid`. `cloneElement` аккуратно расширяет
 * единственный input-ребёнок, не требуя дублировать ARIA в вызывающем
 * коде (паттерн перенесён из `register-tenant-form.tsx`, теперь общий).
 *
 * Если ребёнок — не валидный React-элемент, рендерим как есть: лучше
 * потерять ARIA-описание, чем уронить форму.
 */
export interface FormFieldProps {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly error?: string;
  readonly required?: boolean;
  readonly children: ReactNode;
  readonly className?: string;
}

export function FormField({
  id,
  label,
  hint,
  error,
  required,
  children,
  className,
}: FormFieldProps): JSX.Element {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter((v): v is string => Boolean(v))
    .join(" ");

  const enhanced =
    isValidElement(children) && (describedBy.length > 0 || error)
      ? cloneElement(
          children as React.ReactElement<{
            "aria-describedby"?: string;
            "aria-invalid"?: boolean;
            id?: string;
          }>,
          {
            id,
            "aria-describedby":
              describedBy.length > 0 ? describedBy : undefined,
            "aria-invalid": error ? true : undefined,
          },
        )
      : children;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </Label>
      {enhanced}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="text-xs font-medium text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
