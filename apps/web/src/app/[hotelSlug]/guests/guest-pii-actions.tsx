"use client";

import { Download, ShieldOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { anonymizeGuestAction, exportGuestPiiAction } from "./pii-actions";

/**
 * Hotel PMS — действия PII по гостю в строке таблицы (tasks 15.1, 15.2,
 * 15.7; Req 21.2, 21.3). HOTEL_OWNER: экспорт PII в JSON и анонимизация
 * по запросу гостя (с подтверждением, т.к. операция необратима).
 *
 * Кнопки видны только когда `canManagePii` (роль HOTEL_OWNER), иначе не
 * рендерятся — серверные actions всё равно перепроверяют роль (Req 21.4).
 */
export interface GuestPiiActionsProps {
  readonly guestId: string;
  readonly guestName: string;
  readonly isAnonymized: boolean;
}

export function GuestPiiActions({
  guestId,
  guestName,
  isAnonymized,
}: GuestPiiActionsProps): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const exportPii = (): void => {
    setError(null);
    startTransition(async () => {
      const result = await exportGuestPiiAction(guestId);
      if (result.ok) {
        // Скачиваем JSON UTF-8 на клиенте (Req 21.2).
        const blob = new Blob([result.json], {
          type: "application/json;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `guest-${guestId}.json`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        setError("Не удалось экспортировать данные гостя.");
      }
    });
  };

  const anonymize = (): void => {
    setError(null);
    startTransition(async () => {
      const result = await anonymizeGuestAction(guestId);
      if (result.ok) {
        setConfirmOpen(false);
        router.refresh();
      } else if (result.error === "already_anonymized") {
        setConfirmOpen(false);
        router.refresh();
      } else {
        setError("Не удалось анонимизировать гостя.");
      }
    });
  };

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        onClick={exportPii}
        disabled={pending}
        aria-label={`Экспорт данных гостя ${guestName}`}
        title="Экспорт PII (JSON)"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
      </Button>
      {!isAnonymized ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setConfirmOpen(true)}
          disabled={pending}
          aria-label={`Анонимизировать гостя ${guestName}`}
          title="Анонимизировать (по запросу гостя)"
        >
          <ShieldOff className="h-4 w-4 text-destructive" aria-hidden="true" />
        </Button>
      ) : null}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Анонимизировать гостя?</DialogTitle>
            <DialogDescription>
              Все персональные данные гостя «{guestName}» будут заменены на
              обезличенные значения без возможности восстановления. История
              бронирований и финансовые записи сохранятся. Действие необратимо.
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={pending}
            >
              Отмена
            </Button>
            <Button
              variant="destructive"
              onClick={anonymize}
              disabled={pending}
            >
              {pending ? "Анонимизируем…" : "Анонимизировать"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {error && !confirmOpen ? (
        <span role="alert" className="sr-only">
          {error}
        </span>
      ) : null}
    </>
  );
}
