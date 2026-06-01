"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { type Locale } from "@hotel-pms/shared";

/**
 * Hotel PMS — переключатель темы LIGHT/DARK/система на next-themes
 * (task 12.3, Req 14.2, 14.3, 14.4). Циклически переключает
 * system → light → dark → system. Иконка отражает текущий режим;
 * `aria-label` локализован. До монтирования рендерит нейтральную иконку
 * (next-themes недоступен на SSR), чтобы избежать гидрационного
 * рассогласования.
 */
const LABELS: Record<
  Locale,
  { toLight: string; toDark: string; toSystem: string }
> = {
  ru: {
    toLight: "Переключить на светлую тему",
    toDark: "Переключить на тёмную тему",
    toSystem: "Использовать системную тему",
  },
  kk: {
    toLight: "Ашық тақырыпқа ауысу",
    toDark: "Қараңғы тақырыпқа ауысу",
    toSystem: "Жүйелік тақырыпты қолдану",
  },
  en: {
    toLight: "Switch to light theme",
    toDark: "Switch to dark theme",
    toSystem: "Use system theme",
  },
};

export interface ThemeToggleProps {
  readonly locale?: Locale;
}

export function ThemeToggle({ locale = "ru" }: ThemeToggleProps): JSX.Element {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const labels = LABELS[locale] ?? LABELS.ru;

  // Цикл: system → light → dark → system.
  const next =
    theme === "system" ? "light" : theme === "light" ? "dark" : "system";
  const ariaLabel =
    next === "light"
      ? labels.toLight
      : next === "dark"
        ? labels.toDark
        : labels.toSystem;

  return (
    <Button
      type="button"
      variant="outline"
      size="touch"
      aria-label={ariaLabel}
      onClick={() => setTheme(next)}
    >
      {!mounted ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : theme === "dark" ? (
        <Moon className="h-4 w-4" aria-hidden="true" />
      ) : theme === "light" ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Monitor className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}
