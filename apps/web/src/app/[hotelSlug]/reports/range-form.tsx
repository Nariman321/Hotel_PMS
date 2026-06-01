"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/**
 * Hotel PMS — форма выбора диапазона дат отчёта (task 11.1–11.3).
 *
 * Client-компонент: подставляет `from`/`to` в query текущего маршрута и
 * навигирует, чтобы Server Component перестроил отчёт. Без собственного
 * состояния отчёта — данные считает сервер (Req 15.14 perf).
 */
export interface RangeFormProps {
  readonly basePath: string;
  readonly defaultFrom: string;
  readonly defaultTo: string;
}

export function RangeForm({
  basePath,
  defaultFrom,
  defaultTo,
}: RangeFormProps): JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const [from, setFrom] = useState(params.get("from") ?? defaultFrom);
  const [to, setTo] = useState(params.get("to") ?? defaultTo);

  const apply = (): void => {
    const q = new URLSearchParams();
    q.set("from", from);
    q.set("to", to);
    router.push(`${basePath}?${q.toString()}`);
  };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
      <FormField id="rep-from" label="С даты">
        <Input
          id="rep-from"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </FormField>
      <FormField id="rep-to" label="По дату">
        <Input
          id="rep-to"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </FormField>
      <Button type="button" onClick={apply} size="touch">
        Построить
      </Button>
    </div>
  );
}
