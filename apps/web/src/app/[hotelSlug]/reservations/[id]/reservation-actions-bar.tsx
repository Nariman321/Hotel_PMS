"use client";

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
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { type Locale } from "@hotel-pms/shared";

import { cancelReservation } from "../actions";
import { closeFolioAgain, reopenFolio } from "../folio-actions";
import { checkIn, checkOut, markNoShow } from "../lifecycle-actions";
import {
  localizeReservationError,
  type ReservationErrorKey,
} from "../validation";

/**
 * Hotel PMS — панель действий карточки Reservation (task 5.7, Req 6.x).
 *
 * Client Component: показывает кнопки жизненного цикла в зависимости от
 * текущего статуса брони и состояния Folio (Req 6 — корректные переходы):
 *   - BOOKED → Check-in, NO_SHOW, Cancel;
 *   - CHECKED_IN → Check-out, Cancel;
 *   - CHECKED_OUT → Reopen folio (только HOTEL_OWNER, окно 24ч);
 *   - REOPENED folio → Close again.
 * Серверные экшены сами проверяют права/окна/балансы и возвращают
 * локализованные ошибки — здесь UI лишь вызывает их и показывает
 * результат. На успехе `router.refresh()` подтягивает новое состояние.
 *
 * Видимость кнопок по роли: финальное решение — на сервере (RBAC);
 * `canOwnerActions` лишь скрывает заведомо недоступные кнопки (reopen/
 * close) от не-владельца, чтобы не показывать заведомо отказные действия.
 */
export interface ReservationActionsBarProps {
  readonly reservationId: string;
  readonly status: string;
  readonly folioState: string | null;
  readonly locale: Locale;
  /** true → текущий пользователь HOTEL_OWNER (показывать reopen/close). */
  readonly canOwnerActions: boolean;
}

export function ReservationActionsBar({
  reservationId,
  status,
  folioState,
  locale,
  canOwnerActions,
}: ReservationActionsBarProps): JSX.Element {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reopenOpen, setReopenOpen] = useState(false);

  const run = (
    fn: () => Promise<{ ok: boolean; formError?: ReservationErrorKey }>,
  ): void => {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (result.ok) {
        router.refresh();
      } else {
        setError(
          localizeReservationError(
            result.formError ?? "errors.reservation.unknown",
            locale,
          ),
        );
      }
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {status === "BOOKED" ? (
          <>
            <Button
              disabled={pending}
              onClick={() => run(() => checkIn(reservationId))}
            >
              Заселить
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => run(() => markNoShow(reservationId))}
            >
              Неявка
            </Button>
          </>
        ) : null}

        {status === "CHECKED_IN" ? (
          <Button
            disabled={pending}
            onClick={() => run(() => checkOut(reservationId))}
          >
            Выселить
          </Button>
        ) : null}

        {status === "BOOKED" || status === "CHECKED_IN" ? (
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => run(() => cancelReservation(reservationId))}
          >
            Отменить
          </Button>
        ) : null}

        {canOwnerActions &&
        status === "CHECKED_OUT" &&
        folioState === "CLOSED" ? (
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => setReopenOpen(true)}
          >
            Переоткрыть счёт
          </Button>
        ) : null}

        {canOwnerActions && folioState === "REOPENED" ? (
          <Button
            disabled={pending}
            onClick={() => run(() => closeFolioAgain(reservationId))}
          >
            Закрыть счёт повторно
          </Button>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <ReopenFolioDialog
        open={reopenOpen}
        onOpenChange={setReopenOpen}
        locale={locale}
        onSubmit={(reason) => {
          setReopenOpen(false);
          run(() => reopenFolio(reservationId, reason));
        }}
      />
    </div>
  );
}

function ReopenFolioDialog({
  open,
  onOpenChange,
  locale,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale: Locale;
  onSubmit: (reason: string) => void;
}): JSX.Element {
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Переоткрытие счёта</DialogTitle>
          <DialogDescription>
            Доступно в течение 24 часов после выселения. Укажите причину (1–500
            символов).
          </DialogDescription>
        </DialogHeader>
        <FormField
          id="reopen-reason"
          label="Причина"
          required
          error={localError ?? undefined}
        >
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            onClick={() => {
              const trimmed = reason.trim();
              if (trimmed.length < 1 || trimmed.length > 500) {
                setLocalError(
                  localizeReservationError(
                    "errors.folio.reopenReasonInvalid",
                    locale,
                  ),
                );
                return;
              }
              setLocalError(null);
              onSubmit(trimmed);
            }}
          >
            Переоткрыть
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
