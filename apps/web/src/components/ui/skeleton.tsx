import * as React from "react";

import { cn } from "@/lib/cn";

/**
 * Hotel PMS — Skeleton (shadcn/ui, task 12.7, Req 14.14).
 *
 * Локализованно-нейтральный плейсхолдер загрузки: используется в
 * `loading.tsx` и Suspense-fallback'ах для страниц/блоков, ожидание
 * которых может превысить 200мс (Req 14.14). Анимация `pulse` уважает
 * `prefers-reduced-motion` через глобальное правило в `globals.css`
 * (Req 14.13).
 */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>): JSX.Element {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted", className)}
      aria-hidden="true"
      {...props}
    />
  );
}

export { Skeleton };
