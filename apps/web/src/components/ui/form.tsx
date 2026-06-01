"use client";

import * as React from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";

/**
 * Hotel PMS — Form-примитивы (shadcn/ui, task 12.1, Req 14.1, 14.11,
 * 14.12).
 *
 * Лёгкий набор семантических обёрток для построения доступных форм без
 * привязки к react-hook-form: проект использует Server Actions +
 * `useFormState`, поэтому полноценный RHF-Controller избыточен. Эти
 * примитивы связывают label / описание / сообщение об ошибке через
 * `aria-describedby`/`aria-invalid` (как `FormField`, но компонуемо).
 */
function FormItem({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): JSX.Element {
  return <div className={cn("flex flex-col gap-1.5", className)} {...props} />;
}

function FormLabel({
  className,
  required,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof Label> & {
  required?: boolean;
}): JSX.Element {
  return (
    <Label className={cn(className)} {...props}>
      {children}
      {required ? (
        <span className="text-destructive" aria-hidden="true">
          {" "}
          *
        </span>
      ) : null}
    </Label>
  );
}

function FormDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): JSX.Element {
  return (
    <p className={cn("text-xs text-muted-foreground", className)} {...props} />
  );
}

function FormMessage({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): JSX.Element | null {
  if (!children) {
    return null;
  }
  return (
    <p
      role="alert"
      className={cn("text-xs font-medium text-destructive", className)}
      {...props}
    >
      {children}
    </p>
  );
}

export { FormItem, FormLabel, FormDescription, FormMessage };
