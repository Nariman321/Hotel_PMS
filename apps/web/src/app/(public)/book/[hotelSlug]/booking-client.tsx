"use client";

import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { formatKzt, type Locale } from "@hotel-pms/shared";

import { submitBooking } from "../actions";
import {
  searchAvailability,
  type SearchResultRoomType,
} from "../search-actions";
import { localizeBookingError } from "../search-validation";

/**
 * Hotel PMS — клиентский Booking_Engine (tasks 8.2, 8.4, 8.5; Req 17.6–
 * 17.13, 17.19). Mobile-first: форма поиска → список доступных Room_Type
 * → форма данных гостя → отправка `submitBooking`. На успехе родитель
 * переводит на страницу успеха через confirmToken (показываем сообщение
 * о письме-подтверждении).
 */

export interface BookingClientProps {
  readonly hotelSlug: string;
  readonly hotelName: string;
  readonly locale: Locale;
  readonly contactEmail: string;
}

const BED_TYPE_LABELS: Record<string, string> = {
  SINGLE: "Односпальная",
  DOUBLE: "Двуспальная",
  TWIN: "Две раздельные",
  KING: "King",
  QUEEN: "Queen",
  BUNK: "Двухъярусная",
  SOFA: "Диван",
};

export function BookingClient({
  hotelSlug,
  hotelName,
  locale,
  contactEmail,
}: BookingClientProps): JSX.Element {
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [guests, setGuests] = useState("2");
  const [rooms, setRooms] = useState("1");
  const [results, setResults] = useState<
    readonly SearchResultRoomType[] | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [checkout, setCheckout] = useState<SearchResultRoomType | null>(null);
  const [success, setSuccess] = useState<{ reservationId: string } | null>(
    null,
  );

  const runSearch = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    setError(null);
    setResults(null);
    startSearch(async () => {
      const r = await searchAvailability({
        hotelSlug,
        locale,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        guests: Number(guests),
        rooms: Number(rooms),
      });
      if (r.ok) {
        setResults(r.results);
      } else {
        setError(localizeBookingError(r.error, locale));
      }
    });
  };

  if (success) {
    // Локализованная страница успеха (task 8.12, Req 17.20).
    return (
      <Card>
        <CardHeader>
          <CardTitle>Заявка принята</CardTitle>
          <CardDescription>{hotelName}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            Номер брони:{" "}
            <span className="font-mono">{success.reservationId}</span>
          </p>
          <p>
            Даты: {checkIn} — {checkOut}
          </p>
          <p>
            Мы отправили письмо со ссылкой подтверждения. Бронь станет активной
            после подтверждения по ссылке из письма (ссылка действительна 30
            минут).
          </p>
          <p className="text-muted-foreground">
            Связаться с отелем:{" "}
            <span className="font-medium">{contactEmail}</span>
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{hotelName}</h1>
        <p className="text-sm text-muted-foreground">
          Онлайн-бронирование номеров.
        </p>
      </div>

      <form
        onSubmit={runSearch}
        className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="be-checkin" label="Заезд" required>
            <Input
              type="date"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              required
            />
          </FormField>
          <FormField id="be-checkout" label="Выезд" required>
            <Input
              type="date"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              required
            />
          </FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="be-guests" label="Гостей" required hint="От 1 до 10.">
            <Input
              type="number"
              min={1}
              max={10}
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
              required
            />
          </FormField>
          <FormField id="be-rooms" label="Номеров" required hint="От 1 до 5.">
            <Input
              type="number"
              min={1}
              max={5}
              value={rooms}
              onChange={(e) => setRooms(e.target.value)}
              required
            />
          </FormField>
        </div>
        <Button type="submit" size="touch" disabled={searching}>
          {searching ? "Ищем…" : "Найти номера"}
        </Button>
      </form>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {results !== null ? (
        results.length === 0 ? (
          <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
            На выбранные даты нет доступных номеров. Попробуйте изменить даты.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {results.map((rt) => (
              <li key={rt.roomTypeId}>
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <CardTitle>{rt.name}</CardTitle>
                        <CardDescription>{rt.description}</CardDescription>
                      </div>
                      <Badge variant="secondary">
                        {BED_TYPE_LABELS[rt.bedType] ?? rt.bedType}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm text-muted-foreground">
                      До {rt.baseCapacity} гостей · свободно {rt.freeRoomCount}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-lg font-semibold">
                        {formatKzt(rt.totalPrice)} ₸
                      </span>
                      <Button size="touch" onClick={() => setCheckout(rt)}>
                        Выбрать
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )
      ) : null}

      {checkout ? (
        <CheckoutDialog
          open
          hotelSlug={hotelSlug}
          locale={locale}
          roomType={checkout}
          checkInDate={checkIn}
          checkOutDate={checkOut}
          guests={Number(guests)}
          rooms={Number(rooms)}
          onClose={() => setCheckout(null)}
          onSuccess={(reservationId) => {
            setCheckout(null);
            setSuccess({ reservationId });
          }}
        />
      ) : null}
    </div>
  );
}

const SUBMIT_ERROR_LABELS: Record<string, string> = {
  engine_disabled: "Онлайн-бронирование сейчас недоступно.",
  tenant_not_found: "Отель не найден.",
  guest_invalid:
    "Проверьте корректность данных гостя (ФИО, телефон +7…, email).",
  search_invalid: "Проверьте даты и число гостей/номеров.",
  no_availability:
    "К сожалению, номер только что заняли. Выберите другой вариант.",
  rate_limited: "Слишком много запросов. Подождите немного и попробуйте снова.",
  unknown: "Не удалось оформить бронь. Попробуйте позже.",
};

function CheckoutDialog({
  open,
  hotelSlug,
  locale,
  roomType,
  checkInDate,
  checkOutDate,
  guests,
  rooms,
  onClose,
  onSuccess,
}: {
  open: boolean;
  hotelSlug: string;
  locale: Locale;
  roomType: SearchResultRoomType;
  checkInDate: string;
  checkOutDate: string;
  guests: number;
  rooms: number;
  onClose: () => void;
  onSuccess: (reservationId: string) => void;
}): JSX.Element {
  const [lastName, setLastName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, startSubmit] = useTransition();

  const submit = (): void => {
    setError(null);
    startSubmit(async () => {
      const r = await submitBooking({
        hotelSlug,
        roomTypeId: roomType.roomTypeId,
        checkInDate,
        checkOutDate,
        guestsCount: guests,
        roomsRequested: rooms,
        guest: { lastName, firstName, phone, email },
      });
      if (r.ok) {
        onSuccess(r.reservationId);
      } else {
        setError(SUBMIT_ERROR_LABELS[r.error] ?? SUBMIT_ERROR_LABELS.unknown!);
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Оформление — {roomType.name}</DialogTitle>
          <DialogDescription>
            {checkInDate} — {checkOutDate} · {formatKzt(roomType.totalPrice)} ₸
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="co-last" label="Фамилия" required>
            <Input
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              maxLength={100}
            />
          </FormField>
          <FormField id="co-first" label="Имя" required>
            <Input
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              maxLength={100}
            />
          </FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="co-phone"
            label="Телефон"
            required
            hint="Формат +77001234567."
          >
            <Input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+77001234567"
            />
          </FormField>
          <FormField id="co-email" label="Email" required>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
            />
          </FormField>
        </div>
        {error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button disabled={submitting} onClick={submit}>
            {submitting ? "Оформляем…" : "Забронировать"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
