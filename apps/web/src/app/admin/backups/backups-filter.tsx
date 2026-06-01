"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

/**
 * Hotel PMS — фильтр журнала бэкапов `/admin/backups` (task 16.6,
 * Req 20.11). Диапазон дат (≤365 дней) + результат SUCCESS/FAILURE/ALL.
 * Навигирует через query-параметры (GET-фильтр, SSR-перерисовка).
 */
export interface BackupsFilterProps {
  readonly basePath: string;
  readonly defaultFrom: string;
  readonly defaultTo: string;
}

export function BackupsFilter({
  basePath,
  defaultFrom,
  defaultTo,
}: BackupsFilterProps): JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const [from, setFrom] = useState(params.get("from") ?? defaultFrom);
  const [to, setTo] = useState(params.get("to") ?? defaultTo);
  const [result, setResult] = useState(params.get("result") ?? "ALL");

  const apply = (): void => {
    const q = new URLSearchParams();
    q.set("from", from);
    q.set("to", to);
    q.set("result", result);
    router.push(`${basePath}?${q.toString()}`);
  };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
      <FormField id="backup-from" label="С даты">
        <Input
          id="backup-from"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </FormField>
      <FormField id="backup-to" label="По дату">
        <Input
          id="backup-to"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </FormField>
      <FormField id="backup-result" label="Результат">
        <NativeSelect
          id="backup-result"
          value={result}
          onChange={(e) => setResult(e.target.value)}
        >
          <option value="ALL">Все</option>
          <option value="SUCCESS">Успех</option>
          <option value="FAILURE">Ошибка</option>
        </NativeSelect>
      </FormField>
      <Button type="button" onClick={apply} size="touch">
        Применить
      </Button>
    </div>
  );
}
