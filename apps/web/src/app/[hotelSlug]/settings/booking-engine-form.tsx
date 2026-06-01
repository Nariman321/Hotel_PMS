"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { setBookingEngineEnabled } from "./booking-engine-actions";

/**
 * Hotel PMS — переключатель Booking_Engine для HOTEL_OWNER (task 8.11,
 * Req 17.26–17.28). Показывает текущее состояние и публичную ссылку;
 * кнопка включает/выключает онлайн-бронирование.
 */
export interface BookingEngineFormProps {
  readonly enabled: boolean;
  readonly publicUrl: string;
}

export function BookingEngineForm({
  enabled,
  publicUrl,
}: BookingEngineFormProps): JSX.Element {
  const router = useRouter();
  const [current, setCurrent] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = (): void => {
    setError(null);
    const next = !current;
    startTransition(async () => {
      const r = await setBookingEngineEnabled(next);
      if (r.ok) {
        setCurrent(r.enabled);
        router.refresh();
      } else {
        setError("Не удалось изменить настройку. Попробуйте позже.");
      }
    });
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">Онлайн-бронирование (Booking_Engine)</p>
          <p className="text-sm text-muted-foreground">
            Публичная страница приёма броней без звонка на стойку.
          </p>
        </div>
        <Badge variant={current ? "success" : "secondary"}>
          {current ? "Включено" : "Выключено"}
        </Badge>
      </div>

      {current ? (
        <p className="text-sm">
          Публичная ссылка:{" "}
          <a
            href={publicUrl}
            className="font-mono text-primary underline-offset-2 hover:underline"
          >
            {publicUrl}
          </a>
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div>
        <Button
          onClick={toggle}
          disabled={pending}
          variant={current ? "outline" : "default"}
        >
          {pending ? "Сохраняем…" : current ? "Выключить" : "Включить"}
        </Button>
      </div>
    </div>
  );
}
