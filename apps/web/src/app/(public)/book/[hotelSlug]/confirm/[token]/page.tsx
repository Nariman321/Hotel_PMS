import type { Metadata } from "next";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { confirmReservationByToken } from "../../../actions";

/**
 * Hotel PMS — публичная страница подтверждения брони
 * `/(public)/book/[hotelSlug]/confirm/[token]` (task 8.10, Req 17.29,
 * 17.30).
 *
 * Server Component: вызывает `confirmReservationByToken` (PROVISIONAL →
 * BOOKED в одной транзакции) и показывает локализованный результат.
 * Идемпотентно по UX: повторный переход по уже использованному/
 * просроченному токену показывает сообщение «ссылка недействительна».
 */
export const metadata: Metadata = {
  title: "Подтверждение брони",
};

export const dynamic = "force-dynamic";

export default async function ConfirmPage({
  params,
}: {
  readonly params: { readonly hotelSlug: string; readonly token: string };
}): Promise<JSX.Element> {
  const result = await confirmReservationByToken(
    params.hotelSlug,
    params.token,
  );

  if (result.ok) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Бронь подтверждена</CardTitle>
          <CardDescription>Спасибо! Ваше бронирование активно.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          <p>
            Номер брони:{" "}
            <span className="font-mono">{result.reservationId}</span>
          </p>
        </CardContent>
      </Card>
    );
  }

  const message =
    result.error === "invalid_or_expired"
      ? "Ссылка подтверждения недействительна или истекла (срок действия — 30 минут). Оформите бронь заново."
      : "Не удалось подтвердить бронь. Попробуйте позже или свяжитесь с отелем.";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Подтверждение не выполнено</CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {message}
      </CardContent>
    </Card>
  );
}
