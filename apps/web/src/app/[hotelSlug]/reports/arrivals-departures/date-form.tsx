"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

/**
 * Hotel PMS — выбор даты для ARRIVALS_DEPARTURES (task 11.5, Req 15.12).
 */
export interface DateFormProps {
  readonly basePath: string;
  readonly defaultDate: string;
}

export function DateForm({
  basePath,
  defaultDate,
}: DateFormProps): JSX.Element {
  const router = useRouter();
  const params = useSearchParams();
  const [date, setDate] = useState(params.get("date") ?? defaultDate);

  const apply = (): void => {
    const q = new URLSearchParams();
    q.set("date", date);
    router.push(`${basePath}?${q.toString()}`);
  };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-4">
      <FormField id="ad-date" label="Дата">
        <Input
          id="ad-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </FormField>
      <Button type="button" onClick={apply} size="touch">
        Показать
      </Button>
    </div>
  );
}
