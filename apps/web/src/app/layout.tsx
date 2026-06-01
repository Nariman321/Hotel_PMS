import type { Metadata } from "next";
import { cookies } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import type { ReactNode } from "react";

import { ThemeProvider } from "@/components/theme/theme-provider";
import { WebVitalsReporter } from "@/components/web-vitals/web-vitals-reporter";
import { inter } from "@/lib/fonts";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";

import "./globals.css";

export const metadata: Metadata = {
  title: "Hotel PMS",
  description:
    "Многоарендная SaaS Property Management System для рынка Республики Казахстан.",
};

/**
 * Hotel PMS — root layout.
 *
 * Провайдеры:
 *   - `ThemeProvider` (next-themes, task 12.3): темы LIGHT/DARK + system
 *     auto-detect, anti-FOUC inline-скрипт инжектится next-themes сам
 *     (`suppressHydrationWarning` на <html> обязателен).
 *   - `NextIntlClientProvider` (task 12.8): сообщения ru/kk/en c резервом
 *     на ru; локаль из cookie `NEXT_LOCALE`.
 *   - `WebVitalsReporter` (task 12.10): сбор LCP/INP/CLS (Req 14.8, 14.9).
 *
 * `<html lang>` ставится по локали (Req 12.x). Класс `.dark` теперь
 * полностью под управлением next-themes (старый bootstrap-скрипт удалён).
 */
export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}): Promise<JSX.Element> {
  const jar = cookies();
  const locale = parseLocaleCookie(jar.get(LOCALE_COOKIE_NAME)?.value);
  const messages = await getMessages();

  return (
    <html lang={locale} className={inter.variable} suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <ThemeProvider>
          <NextIntlClientProvider locale={locale} messages={messages}>
            {children}
          </NextIntlClientProvider>
        </ThemeProvider>
        <WebVitalsReporter />
      </body>
    </html>
  );
}
