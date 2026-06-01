"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

/**
 * Hotel PMS — фильтры журнала аудита (task 13.4, Req 13.5).
 * Интервал дат, пользователь, тип события → query текущего маршрута.
 */
export interface AuditFilterFormProps {
  readonly basePath: string;
  readonly eventTypes: readonly string[];
  readonly users: ReadonlyArray<{ id: string; label: string }>;
}

export function AuditFilterForm({
  basePath,
  eventTypes,
  users,
}: AuditFilterFormProps): JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const [from, setFrom] = useState(params.get("from") ?? "");
  const [to, setTo] = useState(params.get("to") ?? "");
  const [userId, setUserId] = useState(params.get("userId") ?? "");
  const [eventType, setEventType] = useState(params.get("eventType") ?? "");

  const apply = (): void => {
    const q = new URLSearchParams();
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    if (userId) q.set("userId", userId);
    if (eventType) q.set("eventType", eventType);
    q.set("page", "1");
    router.push(`${basePath}?${q.toString()}`);
  };

  const reset = (): void => {
    router.push(basePath);
  };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
      <FormField id="audit-from" label="С даты">
        <Input
          id="audit-from"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </FormField>
      <FormField id="audit-to" label="По дату">
        <Input
          id="audit-to"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </FormField>
      <FormField id="audit-user" label="Пользователь">
        <NativeSelect
          id="audit-user"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
        >
          <option value="">Все</option>
          <option value="SYSTEM">SYSTEM</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField id="audit-event" label="Тип события">
        <NativeSelect
          id="audit-event"
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
        >
          <option value="">Все</option>
          {eventTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <div className="flex gap-2">
        <Button type="button" onClick={apply}>
          Применить
        </Button>
        <Button type="button" variant="outline" onClick={reset}>
          Сбросить
        </Button>
      </div>
    </div>
  );
}
