"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

/**
 * Hotel PMS — провайдер тем на next-themes (task 12.3, Req 14.2, 14.3,
 * 14.4).
 *
 * Единый менеджер тем `LIGHT`/`DARK` с авто-детектом
 * `prefers-color-scheme` (`enableSystem`). Управляет классом `.dark` на
 * `<html>` (`attribute="class"`, совпадает с `darkMode: "class"` в
 * Tailwind). `defaultTheme="system"` — Req 14.4 (резерв на системную
 * настройку). next-themes сам инжектит anti-FOUC скрипт в `<head>`,
 * поэтому отдельный bootstrap-скрипт больше не нужен.
 *
 * `disableTransitionOnChange` убирает мигание переходов при смене темы и
 * хорошо сочетается с `prefers-reduced-motion` (Req 14.13).
 */
export function ThemeProvider(
  props: ComponentProps<typeof NextThemesProvider>,
): JSX.Element {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="pms_theme"
      {...props}
    />
  );
}
