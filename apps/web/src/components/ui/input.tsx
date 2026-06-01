import * as React from "react";

import { cn } from "@/lib/cn";

/**
 * Hotel PMS — Input (shadcn/ui, task 3.6, Req 14.1, 14.11).
 *
 * Канонический shadcn Input. Высота `h-10` (≥40px touch-target),
 * focus-ring через `ring` token. `aria-invalid` подсвечивает рамку
 * destructive-цветом — формы выставляют его при ошибке поля.
 */
const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        "aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Input.displayName = "Input";

export { Input };
