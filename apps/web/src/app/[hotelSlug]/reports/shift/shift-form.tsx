"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

/**
 * Hotel PMS — форма параметров SHIFT_REPORT (task 11.4, Req 15.10).
 * Выбор администратора и интервала (datetime-local). Навигирует с query.
 */
export interface ReceptionistOption {
  readonly id: string;
  readonly label: string;
}

export interface ShiftFormProps {
  readonly basePath: string;
  readonly receptionists: readonly ReceptionistOption[];
  readonly defaultFrom: string;
  readonly defaultTo: string;
}

export function ShiftForm({
  basePath,
  receptionists,
  defaultFrom,
  defaultTo,
}: ShiftFormProps): JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const [userId, setUserId] = useState(
    params.get("userId") ?? receptionists[0]?.id ?? "",
  );
  const [from, setFrom] = useState(params.get("from") ?? defaultFrom);
  const [to, setTo] = useState(params.get("to") ?? defaultTo);

  const apply = (): void => {
    const q = new URLSearchParams();
    q.set("userId", userId);
    q.set("from", from);
    q.set("to", to);
    router.push(`${basePath}?${q.toString()}`);
  };

  if (receptionists.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        В отеле нет администраторов стойки для построения отчёта по смене.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
      <FormField id="shift-user" label="Администратор">
        <NativeSelect
          id="shift-user"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        >
          {receptionists.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField id="shift-from" label="Начало смены">
        <Input
          id="shift-from"
          type="datetime-local"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </FormField>
      <FormField id="shift-to" label="Конец смены">
        <Input
          id="shift-to"
          type="datetime-local"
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
