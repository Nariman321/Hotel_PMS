import { Inter } from "next/font/google";

/**
 * Базовый sans-serif шрифт всего PMS.
 *
 * Подключаем подмножества `latin` и `cyrillic`, потому что интерфейс
 * локализован на `ru`, `kk`, `en` (см. Requirement 12). `display: "swap"`
 * убирает FOIT и помогает удерживать LCP ≤ 2.5 с (Requirement 14.8).
 *
 * `variable: "--font-sans"` экспортирует CSS-переменную, которую мы
 * применяем на `<html>` в `app/layout.tsx` и подключаем как первый
 * элемент `theme.fontFamily.sans` в `tailwind.config.ts`. Полная
 * палитра дизайн-токенов будет добавлена в задаче 12.2; здесь — только
 * baseline, требуемый Requirement 14.1 (единая дизайн-система,
 * включая типографику).
 */
export const inter = Inter({
  subsets: ["latin", "cyrillic"],
  display: "swap",
  variable: "--font-sans",
});
