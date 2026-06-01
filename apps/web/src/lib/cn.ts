import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Hotel PMS — `cn` helper (task 3.6, дизайн-система shadcn/ui, Req 14.1).
 *
 * Канонический shadcn-утилитарий: объединяет условные классы через
 * `clsx`, затем разрешает конфликты Tailwind-классов через `twMerge`
 * (например, `px-2` + `px-4` → `px-4`). Все UI-компоненты
 * (`@/components/ui/*`) полагаются на него.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
