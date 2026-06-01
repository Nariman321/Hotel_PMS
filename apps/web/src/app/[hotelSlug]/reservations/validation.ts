/**
 * Hotel PMS — validation, error keys, i18n для Reservation Server Actions
 * (task 4.1, расширяется в 4.3/4.4).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: импортируется из Server Actions, будущего UI и
 * vitest-тестов в обычном Node-окружении.
 *
 * Покрываемые требования (task 4.1):
 *   - Req 5.1   — атрибуты Reservation: roomId, guestId, checkInDate,
 *                 checkOutDate, guestsCount 1..10, notes ≤1000.
 *   - Req 5.3   — Stay_Date semantics `[checkIn, checkOut)`: множество
 *                 дат от заезда включительно до выезда исключительно.
 *   - Req 5.5   — checkOut строго больше checkIn, иначе отказ.
 *   - Req 5.6   — guestsCount в диапазоне 1..10 И не больше baseCapacity
 *                 Room_Type (capacity-проверка — в Server Action, т.к.
 *                 требует БД; здесь валидируем только диапазон 1..10).
 *   - Req 5.7   — notes ≤1000 символов.
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Семантика дат. `checkInDate`/`checkOutDate` — ISO `YYYY-MM-DD`.
 * Cross-field правило `checkOut > checkIn` (Req 5.5) проверяется через
 * `.superRefine`. Хранятся как `@db.Date` (UTC midnight через
 * `isoDateToUtcDate`), как и RatePlan/Guest dateOfBirth.
 */

import { z } from "zod";

import { type Locale } from "@hotel-pms/shared";

// =========================================================================
// Constraints
// =========================================================================

/** guestsCount — Req 5.1, 5.6: целое 1..10. */
export const RESERVATION_GUESTS_MIN = 1;
export const RESERVATION_GUESTS_MAX = 10;

/** notes — Req 5.1, 5.7: до 1000 символов. */
export const RESERVATION_NOTES_MAX = 1000;

/** ISO 8601 calendar-date (`YYYY-MM-DD`). */
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// =========================================================================
// Primitive zod schemas
// =========================================================================

export const reservationRoomIdSchema = z.string().uuid();
export const reservationGuestIdSchema = z.string().uuid();

export const reservationGuestsCountSchema = z
  .number()
  .int()
  .min(RESERVATION_GUESTS_MIN)
  .max(RESERVATION_GUESTS_MAX);

/**
 * notes — опционально, до 1000 символов. Пустую строку/`null`/`undefined`
 * нормализуем к `undefined` (в БД пишем `null`). Управляющие символы
 * допускаем (это свободный текст-примечание), кроме `\u0000` (NUL не
 * хранится в Postgres text).
 */
export const reservationNotesSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v !== "string") {
      return undefined;
    }
    const trimmed = v.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .pipe(
    z
      .string()
      .max(RESERVATION_NOTES_MAX)
      .regex(/^[^\u0000]*$/u, "Notes must not contain NUL characters.")
      .optional(),
  );

/**
 * ISO-дата с проверкой календарной валидности (round-trip Date.UTC
 * отсекает `2026-02-30`). Та же логика, что в RatePlan/Guest.
 */
export const reservationDateSchema = z
  .string()
  .regex(ISO_DATE_REGEX)
  .refine(
    (s) => {
      const [yStr, mStr, dStr] = s.split("-");
      const y = Number(yStr);
      const m = Number(mStr);
      const d = Number(dStr);
      if (m < 1 || m > 12 || d < 1 || d > 31) {
        return false;
      }
      const utc = Date.UTC(y, m - 1, d);
      const dt = new Date(utc);
      return (
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === m - 1 &&
        dt.getUTCDate() === d
      );
    },
    { message: "Date must be a valid Gregorian calendar date." },
  );

/** ISO-дата `YYYY-MM-DD` → `Date` в UTC midnight (для `@db.Date`). */
export function isoDateToUtcDate(isoDate: string): Date {
  const [yStr, mStr, dStr] = isoDate.split("-");
  return new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
}

/**
 * Число ночей (Stay_Date) в диапазоне `[checkIn, checkOut)` (Req 5.3).
 * Заезд 10-го, выезд 12-го → 2 ночи (Stay_Date 10 и 11). Возвращает
 * целое число суток UTC между датами.
 */
export function nightsBetween(checkInIso: string, checkOutIso: string): number {
  const MS_PER_DAY = 86_400_000;
  const inMs = isoDateToUtcDate(checkInIso).getTime();
  const outMs = isoDateToUtcDate(checkOutIso).getTime();
  return Math.round((outMs - inMs) / MS_PER_DAY);
}

// =========================================================================
// Composite schema
// =========================================================================

const reservationBaseShape = z.object({
  roomId: reservationRoomIdSchema,
  guestId: reservationGuestIdSchema,
  checkInDate: reservationDateSchema,
  checkOutDate: reservationDateSchema,
  guestsCount: reservationGuestsCountSchema,
  notes: reservationNotesSchema,
});

/**
 * Cross-field: checkOut строго больше checkIn (Req 5.5). Issue
 * прикрепляется к `["checkOutDate"]` и помечается `params.kind = "range"`,
 * чтобы `fieldErrorsFromZod` отличил «дата невалидна» от «диапазон
 * невалиден».
 */
function applyDateOrderConstraint(
  value: { checkInDate: string; checkOutDate: string },
  ctx: z.RefinementCtx,
): void {
  if (nightsBetween(value.checkInDate, value.checkOutDate) <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["checkOutDate"],
      message: "checkOutDate must be strictly after checkInDate (Req 5.5).",
      params: { kind: "range" },
    });
  }
}

export const createReservationSchema = reservationBaseShape.superRefine(
  (value, ctx) => {
    applyDateOrderConstraint(value, ctx);
  },
);
export type CreateReservationInput = z.infer<typeof createReservationSchema>;

/**
 * Update-схема для дат и Room (task 4.3, Req 5.8, 5.9). Меняем roomId и
 * диапазон дат + (опц.) guestsCount/notes. `id` — UUID обязателен.
 * Cross-field `checkOut > checkIn` тот же, что в create. Capacity и
 * блокировка терминальных статусов проверяются в Server Action (БД).
 */
export const updateReservationSchema = reservationBaseShape
  .extend({ id: z.string().uuid() })
  .superRefine((value, ctx) => {
    applyDateOrderConstraint(value, ctx);
  });
export type UpdateReservationInput = z.infer<typeof updateReservationSchema>;

/**
 * Схема обновления ТОЛЬКО примечаний (Req 5.11): даже для Reservation в
 * статусе CHECKED_OUT/CANCELLED разрешено менять notes. `id` + notes.
 */
export const updateReservationNotesSchema = z.object({
  id: z.string().uuid(),
  notes: reservationNotesSchema,
});
export type UpdateReservationNotesInput = z.infer<
  typeof updateReservationNotesSchema
>;

// =========================================================================
// Field error mapping
// =========================================================================

export type ReservationField =
  | "roomId"
  | "guestId"
  | "checkInDate"
  | "checkOutDate"
  | "guestsCount"
  | "notes";

/** Закрытый набор i18n-ключей ошибок Reservation (task 4.1, 12.13). */
export type ReservationErrorKey =
  | "errors.reservation.roomInvalid"
  | "errors.reservation.roomNotFound"
  | "errors.reservation.guestInvalid"
  | "errors.reservation.guestNotFound"
  | "errors.reservation.dateInvalid"
  | "errors.reservation.dateRangeInvalid"
  | "errors.reservation.guestsCountInvalid"
  | "errors.reservation.guestsExceedCapacity"
  | "errors.reservation.notesTooLong"
  | "errors.reservation.overlap"
  | "errors.reservation.editLocked"
  | "errors.reservation.checkInWrongStatus"
  | "errors.reservation.checkInTooEarly"
  | "errors.reservation.checkOutWrongStatus"
  | "errors.reservation.outstandingBalance"
  | "errors.reservation.noShowNotAllowed"
  | "errors.reservation.roomOutOfOrder"
  | "errors.reservation.housekeepingNotReady"
  | "errors.folio.reopenWindowExpired"
  | "errors.folio.reopenForbidden"
  | "errors.folio.reopenReasonInvalid"
  | "errors.folio.notCheckedOut"
  | "errors.folio.notReopened"
  | "errors.folio.closeOutstandingBalance"
  | "errors.reservation.notFound"
  | "errors.reservation.unknown";

export type ReservationFieldErrors = Partial<
  Record<ReservationField, ReservationErrorKey>
>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const RESERVATION_FALLBACK_LOCALE: Locale = "ru";

const RESERVATION_MESSAGES: Readonly<
  Record<ReservationErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.reservation.roomInvalid": {
    ru: "Выберите номер из списка.",
    kk: "Тізімнен бөлмені таңдаңыз.",
    en: "Choose a room from the list.",
  },
  "errors.reservation.roomNotFound": {
    ru: "Номер не найден или удалён. Обновите список и выберите другой номер.",
    kk: "Бөлме табылмады немесе жойылған. Тізімді жаңартып, басқа бөлмені таңдаңыз.",
    en: "Room not found or deleted. Refresh and choose another room.",
  },
  "errors.reservation.guestInvalid": {
    ru: "Выберите гостя.",
    kk: "Қонақты таңдаңыз.",
    en: "Choose a guest.",
  },
  "errors.reservation.guestNotFound": {
    ru: "Гость не найден. Обновите список и выберите другого гостя.",
    kk: "Қонақ табылмады. Тізімді жаңартып, басқа қонақты таңдаңыз.",
    en: "Guest not found. Refresh and choose another guest.",
  },
  "errors.reservation.dateInvalid": {
    ru: "Введите валидные даты заезда и выезда в формате ГГГГ-ММ-ДД.",
    kk: "Кіру және шығу күндерін ЖЖЖЖ-АА-КК пішімінде енгізіңіз.",
    en: "Enter valid check-in and check-out dates in YYYY-MM-DD format.",
  },
  "errors.reservation.dateRangeInvalid": {
    ru: "Дата выезда должна быть строго позже даты заезда.",
    kk: "Шығу күні кіру күнінен кейін болуы керек.",
    en: "Check-out date must be strictly after the check-in date.",
  },
  "errors.reservation.guestsCountInvalid": {
    ru: `Число гостей должно быть целым от ${RESERVATION_GUESTS_MIN} до ${RESERVATION_GUESTS_MAX}.`,
    kk: `Қонақтар саны ${RESERVATION_GUESTS_MIN}–${RESERVATION_GUESTS_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Number of guests must be an integer between ${RESERVATION_GUESTS_MIN} and ${RESERVATION_GUESTS_MAX}.`,
  },
  "errors.reservation.guestsExceedCapacity": {
    ru: "Число гостей превышает базовую вместимость выбранной категории номера.",
    kk: "Қонақтар саны таңдалған бөлме санатының базалық сыйымдылығынан асып тұр.",
    en: "Number of guests exceeds the base capacity of the selected room type.",
  },
  "errors.reservation.notesTooLong": {
    ru: `Примечание не должно превышать ${RESERVATION_NOTES_MAX} символов.`,
    kk: `Ескертпе ${RESERVATION_NOTES_MAX} таңбадан аспауы керек.`,
    en: `Notes must not exceed ${RESERVATION_NOTES_MAX} characters.`,
  },
  "errors.reservation.overlap": {
    ru: "Выбранный номер уже занят на эти даты. Выберите другой номер или другие даты.",
    kk: "Таңдалған бөлме осы күндерге бос емес. Басқа бөлмені немесе басқа күндерді таңдаңыз.",
    en: "The selected room is already booked for these dates. Choose another room or dates.",
  },
  "errors.reservation.editLocked": {
    ru: "Бронирование в статусе «выселен» или «отменено» нельзя изменить, кроме примечаний.",
    kk: "«Шығып кетті» немесе «болдырылмады» күйіндегі брондауды ескертпелерден басқа өзгерту мүмкін емес.",
    en: "A checked-out or cancelled reservation cannot be edited except for its notes.",
  },
  "errors.reservation.checkInWrongStatus": {
    ru: "Заселение возможно только для брони в статусе «забронировано» с назначенным номером.",
    kk: "Тіркелу тек бөлмесі тағайындалған «брондалған» күйіндегі брондау үшін мүмкін.",
    en: "Check-in is only possible for a BOOKED reservation with an assigned room.",
  },
  "errors.reservation.checkInTooEarly": {
    ru: "Нельзя заселить раньше даты заезда.",
    kk: "Кіру күнінен бұрын тіркеуге болмайды.",
    en: "Cannot check in before the check-in date.",
  },
  "errors.reservation.checkOutWrongStatus": {
    ru: "Выселение возможно только для брони в статусе «заселён».",
    kk: "Шығу тек «тіркелген» күйіндегі брондау үшін мүмкін.",
    en: "Check-out is only possible for a CHECKED_IN reservation.",
  },
  "errors.reservation.outstandingBalance": {
    ru: "Невозможно выселить: на счёте есть непогашенный остаток. Закройте баланс и повторите.",
    kk: "Шығу мүмкін емес: шотта өтелмеген қалдық бар. Балансты жауып, қайталаңыз.",
    en: "Cannot check out: the folio has an outstanding balance. Settle it and try again.",
  },
  "errors.reservation.noShowNotAllowed": {
    ru: "Отметка «неявка» доступна только если заезд просрочен более чем на 24 часа и бронь в статусе «забронировано».",
    kk: "«Келмеу» белгісі тек кіру 24 сағаттан астам кешіктірілгенде және брондау «брондалған» күйінде болғанда қолжетімді.",
    en: "No-show can only be set when check-in is over 24 hours overdue and the reservation is still BOOKED.",
  },
  "errors.reservation.roomOutOfOrder": {
    ru: "Номер выведен из эксплуатации (OUT_OF_ORDER) — заселение невозможно.",
    kk: "Бөлме пайдаланудан шығарылған (OUT_OF_ORDER) — тіркеу мүмкін емес.",
    en: "The room is OUT_OF_ORDER — check-in is not possible.",
  },
  "errors.reservation.housekeepingNotReady": {
    ru: "Номер не готов (статус уборки не «чистый» и не «проверен»). Подтвердите заселение явно.",
    kk: "Бөлме дайын емес (тазалау күйі «таза» немесе «тексерілген» емес). Тіркеуді нақты растаңыз.",
    en: "The room is not ready (housekeeping is not CLEAN/INSPECTED). Confirm the walk-in explicitly.",
  },
  "errors.folio.reopenWindowExpired": {
    ru: "Окно реоткрытия истекло: с момента выселения прошло более 24 часов.",
    kk: "Қайта ашу терезесі бітті: шығудан бері 24 сағаттан асты.",
    en: "The reopen window has expired: more than 24 hours have passed since check-out.",
  },
  "errors.folio.reopenForbidden": {
    ru: "Реоткрытие счёта доступно только владельцу отеля для брони в статусе «выселен».",
    kk: "Шотты қайта ашу тек қонақүй иесіне «шығып кеткен» брондау үшін қолжетімді.",
    en: "Reopening a folio is only allowed for the hotel owner on a checked-out reservation.",
  },
  "errors.folio.reopenReasonInvalid": {
    ru: "Укажите причину реоткрытия длиной от 1 до 500 символов.",
    kk: "Қайта ашу себебін 1–500 таңба аралығында көрсетіңіз.",
    en: "Provide a reopen reason between 1 and 500 characters.",
  },
  "errors.folio.notCheckedOut": {
    ru: "Реоткрытие возможно только для брони в статусе «выселен».",
    kk: "Қайта ашу тек «шығып кеткен» күйіндегі брондау үшін мүмкін.",
    en: "Reopening is only possible for a checked-out reservation.",
  },
  "errors.folio.notReopened": {
    ru: "Повторное закрытие возможно только для счёта в состоянии «реоткрыт».",
    kk: "Қайта жабу тек «қайта ашылған» күйіндегі шот үшін мүмкін.",
    en: "Closing again is only possible for a folio in the REOPENED state.",
  },
  "errors.folio.closeOutstandingBalance": {
    ru: "Невозможно закрыть счёт: есть непогашенный остаток. Погасите баланс и повторите.",
    kk: "Шотты жабу мүмкін емес: өтелмеген қалдық бар. Балансты өтеп, қайталаңыз.",
    en: "Cannot close the folio: there is an outstanding balance. Settle it and try again.",
  },
  "errors.reservation.notFound": {
    ru: "Бронирование не найдено.",
    kk: "Брондау табылмады.",
    en: "Reservation not found.",
  },
  "errors.reservation.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки Reservation. Неизвестный ключ или язык падают
 * в резерв на ru (Req 12.13).
 */
export function localizeReservationError(
  key: ReservationErrorKey,
  locale: Locale = RESERVATION_FALLBACK_LOCALE,
): string {
  const entry = RESERVATION_MESSAGES[key];
  if (!entry) {
    return RESERVATION_MESSAGES["errors.reservation.unknown"][
      RESERVATION_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[RESERVATION_FALLBACK_LOCALE];
}

function pathToFieldAndKey(
  issue: z.ZodIssue,
): { field: ReservationField; key: ReservationErrorKey } | null {
  const head = issue.path[0];
  if (head === "roomId") {
    return { field: "roomId", key: "errors.reservation.roomInvalid" };
  }
  if (head === "guestId") {
    return { field: "guestId", key: "errors.reservation.guestInvalid" };
  }
  if (head === "guestsCount") {
    return {
      field: "guestsCount",
      key: "errors.reservation.guestsCountInvalid",
    };
  }
  if (head === "notes") {
    return { field: "notes", key: "errors.reservation.notesTooLong" };
  }
  if (head === "checkInDate") {
    return { field: "checkInDate", key: "errors.reservation.dateInvalid" };
  }
  if (head === "checkOutDate") {
    const params = (issue as { params?: { kind?: unknown } }).params;
    if (issue.code === z.ZodIssueCode.custom && params?.kind === "range") {
      return {
        field: "checkOutDate",
        key: "errors.reservation.dateRangeInvalid",
      };
    }
    return { field: "checkOutDate", key: "errors.reservation.dateInvalid" };
  }
  return null;
}

/** Преобразует `ZodError` в `ReservationFieldErrors` (первый wins на поле). */
export function fieldErrorsFromZod(error: z.ZodError): ReservationFieldErrors {
  const errors: ReservationFieldErrors = {};
  for (const issue of error.issues) {
    const mapped = pathToFieldAndKey(issue);
    if (!mapped) {
      continue;
    }
    if (errors[mapped.field] !== undefined) {
      continue;
    }
    errors[mapped.field] = mapped.key;
  }
  return errors;
}

// =========================================================================
// FormData / input adapters
// =========================================================================

export interface RawReservationInput {
  readonly roomId?: unknown;
  readonly guestId?: unknown;
  readonly checkInDate?: unknown;
  readonly checkOutDate?: unknown;
  readonly guestsCount?: unknown;
  readonly notes?: unknown;
}

/**
 * Приводит «сырой» вход к форме под schema. `guestsCount` из FormData —
 * строка → число (пустая/нечисловая → NaN, чтобы schema выдала
 * `guestsCountInvalid`). Остальные поля передаются как есть; schema
 * сама нормализует/валидирует.
 */
export function shapeReservationInput(raw: RawReservationInput): {
  roomId: unknown;
  guestId: unknown;
  checkInDate: unknown;
  checkOutDate: unknown;
  guestsCount: unknown;
  notes: unknown;
} {
  let guestsCount: unknown = raw.guestsCount;
  if (typeof guestsCount === "string") {
    const trimmed = guestsCount.trim();
    guestsCount = trimmed === "" ? Number.NaN : Number(trimmed);
  }
  return {
    roomId: raw.roomId,
    guestId: raw.guestId,
    checkInDate: raw.checkInDate,
    checkOutDate: raw.checkOutDate,
    guestsCount,
    notes: raw.notes,
  };
}
