import { type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/**
 * Hotel PMS — валидация параметров поиска Booking_Engine (task 8.2, Req
 * 17.6, 17.7) + i18n (fallback на ru, Req 12.13).
 *
 * Чистый модуль: даты (валидная календарная, checkOut > checkIn), число
 * гостей 1..10, число номеров 1..5. Локали Booking_Engine — ru/kk/en.
 */

export const BE_GUESTS_MIN = 1;
export const BE_GUESTS_MAX = 10;
export const BE_ROOMS_MIN = 1;
export const BE_ROOMS_MAX = 5;

export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const MS_PER_DAY = 86_400_000;

function isoToUtcMs(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!);
}

/** Валидная календарная ISO-дата (round-trip Date.UTC). */
export const beDateSchema = z
  .string()
  .regex(ISO_DATE_REGEX)
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number);
    if (m! < 1 || m! > 12 || d! < 1 || d! > 31) {
      return false;
    }
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m! - 1 &&
      dt.getUTCDate() === d
    );
  });

const searchShape = z.object({
  checkInDate: beDateSchema,
  checkOutDate: beDateSchema,
  guests: z.number().int().min(BE_GUESTS_MIN).max(BE_GUESTS_MAX),
  rooms: z.number().int().min(BE_ROOMS_MIN).max(BE_ROOMS_MAX),
});

export const bookingSearchSchema = searchShape.superRefine((value, ctx) => {
  // Req 17.7: checkOut строго больше checkIn.
  if (isoToUtcMs(value.checkOutDate) <= isoToUtcMs(value.checkInDate)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["checkOutDate"],
      message: "checkOut must be after checkIn",
      params: { kind: "range" },
    });
  }
});
export type BookingSearchInput = z.infer<typeof bookingSearchSchema>;

// =========================================================================
// i18n
// =========================================================================

export type BookingSearchErrorKey =
  | "errors.booking.dateInvalid"
  | "errors.booking.dateRangeInvalid"
  | "errors.booking.guestsInvalid"
  | "errors.booking.roomsInvalid"
  | "errors.booking.rateLimited"
  | "errors.booking.botChallenge"
  | "errors.booking.unknown";

export const BOOKING_FALLBACK_LOCALE: Locale = "ru";

const BOOKING_MESSAGES: Readonly<
  Record<BookingSearchErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.booking.dateInvalid": {
    ru: "Укажите корректные даты заезда и выезда.",
    kk: "Кіру және шығу күндерін дұрыс көрсетіңіз.",
    en: "Enter valid check-in and check-out dates.",
  },
  "errors.booking.dateRangeInvalid": {
    ru: "Дата выезда должна быть позже даты заезда.",
    kk: "Шығу күні кіру күнінен кейін болуы керек.",
    en: "Check-out date must be after the check-in date.",
  },
  "errors.booking.guestsInvalid": {
    ru: `Число гостей должно быть от ${BE_GUESTS_MIN} до ${BE_GUESTS_MAX}.`,
    kk: `Қонақтар саны ${BE_GUESTS_MIN}–${BE_GUESTS_MAX} аралығында болуы керек.`,
    en: `Number of guests must be between ${BE_GUESTS_MIN} and ${BE_GUESTS_MAX}.`,
  },
  "errors.booking.roomsInvalid": {
    ru: `Число номеров должно быть от ${BE_ROOMS_MIN} до ${BE_ROOMS_MAX}.`,
    kk: `Бөлмелер саны ${BE_ROOMS_MIN}–${BE_ROOMS_MAX} аралығында болуы керек.`,
    en: `Number of rooms must be between ${BE_ROOMS_MIN} and ${BE_ROOMS_MAX}.`,
  },
  "errors.booking.rateLimited": {
    ru: "Слишком много запросов. Подождите немного и попробуйте снова.",
    kk: "Сұраулар тым көп. Сәл күтіп, қайталап көріңіз.",
    en: "Too many requests. Please wait a moment and try again.",
  },
  "errors.booking.botChallenge": {
    ru: "Не удалось пройти проверку на бота. Обновите страницу и попробуйте снова.",
    kk: "Бот тексеруінен өту мүмкін болмады. Бетті жаңартып, қайталап көріңіз.",
    en: "Bot verification failed. Refresh the page and try again.",
  },
  "errors.booking.unknown": {
    ru: "Не удалось выполнить поиск. Попробуйте позже.",
    kk: "Іздеуді орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not perform the search. Please try again later.",
  },
};

export function localizeBookingError(
  key: BookingSearchErrorKey,
  locale: Locale = BOOKING_FALLBACK_LOCALE,
): string {
  const entry = BOOKING_MESSAGES[key];
  if (!entry) {
    return BOOKING_MESSAGES["errors.booking.unknown"][BOOKING_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[BOOKING_FALLBACK_LOCALE];
}

/** Первый ключ ошибки из ZodError для формы поиска. */
export function firstSearchErrorKey(error: z.ZodError): BookingSearchErrorKey {
  for (const issue of error.issues) {
    const head = issue.path[0];
    if (head === "checkInDate") {
      return "errors.booking.dateInvalid";
    }
    if (head === "checkOutDate") {
      const params = (issue as { params?: { kind?: unknown } }).params;
      if (issue.code === z.ZodIssueCode.custom && params?.kind === "range") {
        return "errors.booking.dateRangeInvalid";
      }
      return "errors.booking.dateInvalid";
    }
    if (head === "guests") {
      return "errors.booking.guestsInvalid";
    }
    if (head === "rooms") {
      return "errors.booking.roomsInvalid";
    }
  }
  return "errors.booking.unknown";
}
