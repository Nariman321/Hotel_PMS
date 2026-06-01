"use client";

import { useTransition } from "react";

import { setLocaleAction } from "@/components/preferences-bar/actions";
import { NativeSelect } from "@/components/ui/native-select";
import { type Locale } from "@hotel-pms/shared";

/**
 * Hotel PMS — переключатель языка через Server Action (task 12.8,
 * Req 12.5). Пишет cookie `NEXT_LOCALE` (тот же источник, что читает
 * next-intl `request.ts`) и обновляет страницу. Доступен на всех экранах,
 * включая аутентифицированные.
 */
const LABELS: Record<Locale, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
};

export interface LocaleSwitcherProps {
  readonly current: Locale;
}

export function LocaleSwitcher({ current }: LocaleSwitcherProps): JSX.Element {
  const [pending, startTransition] = useTransition();

  const onChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
    const value = e.target.value;
    const fd = new FormData();
    fd.set("locale", value);
    startTransition(() => {
      void setLocaleAction(fd);
    });
  };

  return (
    <NativeSelect
      aria-label="Язык интерфейса"
      defaultValue={current}
      onChange={onChange}
      disabled={pending}
      className="h-9 w-auto"
    >
      {(Object.keys(LABELS) as Locale[]).map((loc) => (
        <option key={loc} value={loc}>
          {LABELS[loc]}
        </option>
      ))}
    </NativeSelect>
  );
}
