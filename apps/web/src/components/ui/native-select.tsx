import * as React from "react";

import { cn } from "@/lib/cn";

/**
 * Hotel PMS — NativeSelect (task 3.6, Req 14.1, 14.6, 14.11).
 *
 * Стилизованный нативный `<select>`. Выбран намеренно вместо Radix
 * Select для форм CRUD: нативный select работает без client JS
 * (прогрессивное усиление, как PreferencesBar), доступен с клавиатуры
 * из коробки и не ломает submit формы в Server Action. Высота `h-10`
 * (touch-friendly), focus-ring через `ring` token.
 */
const NativeSelect = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => {
  return (
    <select
      ref={ref}
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        "aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
});
NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
