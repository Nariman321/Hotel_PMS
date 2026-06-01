"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type Locale } from "@hotel-pms/shared";

import { changeHousekeepingStatus } from "./actions";
import {
  ALL_HOUSEKEEPING_STATUSES,
  HOUSEKEEPER_ALLOWED_STATUSES,
  localizeHousekeepingError,
  type HousekeepingStatus,
} from "./validation";

/**
 * Hotel PMS — клиентский список номеров housekeeping (tasks 7.1–7.3,
 * Req 10.1, 10.2, 14.6, 14.7).
 *
 * Mobile-first: карточки номеров в одну колонку на мобильном, сетка на
 * больших экранах. Каждая карточка — текущий статус + кнопки перехода
 * (touch-target ≥44px, Req 14.6/14.7). Набор доступных кнопок зависит
 * от роли: HOUSEKEEPER видит CLEAN/DIRTY/INSPECTED (Req 10.2);
 * HOTEL_OWNER — все, включая OUT_OF_ORDER (Req 10.4). Номера в
 * OUT_OF_ORDER для HOUSEKEEPER отображаются заблокированными (Req 10.3).
 */

export interface HousekeepingRoomView {
  readonly id: string;
  readonly number: string;
  readonly roomTypeLabel: string;
  readonly floor: number;
  readonly status: HousekeepingStatus;
}

export interface HousekeepingClientProps {
  readonly rooms: readonly HousekeepingRoomView[];
  readonly canManageOutOfOrder: boolean; // true → HOTEL_OWNER
  readonly locale: Locale;
}

const STATUS_LABEL: Record<HousekeepingStatus, string> = {
  CLEAN: "Чистый",
  DIRTY: "Грязный",
  INSPECTED: "Проверен",
  OUT_OF_ORDER: "Не в строю",
};

const STATUS_VARIANT: Record<
  HousekeepingStatus,
  "success" | "warning" | "secondary" | "destructive"
> = {
  CLEAN: "success",
  DIRTY: "warning",
  INSPECTED: "secondary",
  OUT_OF_ORDER: "destructive",
};

export function HousekeepingClient({
  rooms,
  canManageOutOfOrder,
  locale,
}: HousekeepingClientProps): JSX.Element {
  const router = useRouter();
  const [pendingRoom, setPendingRoom] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Доступные роли статусы: владелец — все; иначе CLEAN/DIRTY/INSPECTED.
  const availableStatuses: readonly HousekeepingStatus[] = canManageOutOfOrder
    ? ALL_HOUSEKEEPING_STATUSES
    : HOUSEKEEPER_ALLOWED_STATUSES;

  const change = (roomId: string, status: HousekeepingStatus): void => {
    setError(null);
    setPendingRoom(roomId);
    startTransition(async () => {
      const result = await changeHousekeepingStatus({ roomId, status });
      setPendingRoom(null);
      if (result.ok) {
        router.refresh();
      } else {
        setError(localizeHousekeepingError(result.formError, locale));
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {rooms.length === 0 ? (
        <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Нет номеров.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => {
            const locked =
              room.status === "OUT_OF_ORDER" && !canManageOutOfOrder;
            return (
              <li
                key={room.id}
                className="flex flex-col gap-3 rounded-lg border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">№ {room.number}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {room.roomTypeLabel} · этаж {room.floor}
                    </p>
                  </div>
                  <Badge variant={STATUS_VARIANT[room.status]}>
                    {STATUS_LABEL[room.status]}
                  </Badge>
                </div>

                {locked ? (
                  <p className="text-xs text-muted-foreground">
                    Номер не в строю — изменение доступно только владельцу.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {availableStatuses
                      .filter((s) => s !== room.status)
                      .map((s) => (
                        <Button
                          key={s}
                          size="touch"
                          variant={
                            s === "OUT_OF_ORDER" ? "destructive" : "outline"
                          }
                          disabled={pendingRoom === room.id}
                          onClick={() => change(room.id, s)}
                        >
                          {STATUS_LABEL[s]}
                        </Button>
                      ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
