/**
 * Hotel PMS — общие zod-схемы доменных enum'ов и идентификаторов.
 *
 * Эти схемы — единый источник правды для валидации Server Action входов
 * и для derived TypeScript-типов через `z.infer`. Перечисления
 * соответствуют значениям enum в Prisma schema (см. design.md §5).
 *
 * Каждая схема экспортируется парой "схема + тип", чтобы на стороне
 * Next.js (`apps/web`) и фоновых воркеров (`apps/workers`) можно было
 * импортировать и runtime-валидатор, и compile-time тип из одного места.
 */

import { z } from "zod";

/**
 * Hotel_Slug формата Req 1.5:
 *   - только символы `a-z`, `0-9` и `-`;
 *   - длина 3–40;
 *   - не начинается и не заканчивается на `-`.
 *
 * Регулярное выражение разрешает односимвольные slug'и из шаблона,
 * но `.min(3)` отрезает их явно — так читать requirements проще.
 */
export const hotelSlugSchema = z
  .string()
  .min(3)
  .max(40)
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/,
    "Hotel slug must contain only lowercase a-z, 0-9, and '-' (no leading or trailing dash).",
  );
export type HotelSlug = z.infer<typeof hotelSlugSchema>;

/**
 * Адрес электронной почты, длина до 254 символов
 * (Requirements 7.1, 7.6, 11.1, 19.1).
 */
export const emailSchema = z.string().email().max(254);
export type Email = z.infer<typeof emailSchema>;

/**
 * Номер телефона в формате E.164 (Req 7.1, 7.7):
 * `+`, далее цифра 1–9, далее 6–14 цифр.
 */
export const e164PhoneSchema = z
  .string()
  .regex(
    /^\+[1-9]\d{6,14}$/,
    "Phone must be in E.164 format: '+' then 7–15 digits, first digit non-zero.",
  );
export type E164Phone = z.infer<typeof e164PhoneSchema>;

/** Поддерживаемые языки интерфейса (Req 12.1, 12.2). */
export const localeSchema = z.enum(["ru", "kk", "en"]);
export type Locale = z.infer<typeof localeSchema>;

/**
 * Канал создания Reservation (Req 5, Req 16, Req 17).
 * См. `BookingSource` enum в design.md §5.
 */
export const bookingSourceSchema = z.enum([
  "FRONT_DESK",
  "WALK_IN",
  "BOOKING_ENGINE",
]);
export type BookingSource = z.infer<typeof bookingSourceSchema>;

/**
 * Reservation_Status (Req 5.1, 5.13). Порядок значений соответствует
 * жизненному циклу: PROVISIONAL/BOOKED → CHECKED_IN → CHECKED_OUT,
 * либо терминальные CANCELLED / NO_SHOW.
 */
export const reservationStatusSchema = z.enum([
  "PROVISIONAL",
  "BOOKED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "CANCELLED",
  "NO_SHOW",
]);
export type ReservationStatus = z.infer<typeof reservationStatusSchema>;

/** Housekeeping_Status (Req 10). */
export const housekeepingStatusSchema = z.enum([
  "CLEAN",
  "DIRTY",
  "INSPECTED",
  "OUT_OF_ORDER",
]);
export type HousekeepingStatus = z.infer<typeof housekeepingStatusSchema>;

/** Метод оплаты Folio (Req 9.3, 9.10). */
export const paymentMethodSchema = z.enum([
  "CASH",
  "CARD",
  "BANK_TRANSFER",
  "KASPI",
]);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

/** Charge_Category (Req 9 glossary, 9.15). */
export const chargeCategorySchema = z.enum([
  "LODGING",
  "FOOD_BEVERAGE",
  "OTHER",
]);
export type ChargeCategory = z.infer<typeof chargeCategorySchema>;

/** Роли пользователей (Req 2.4–2.8). */
export const roleSchema = z.enum([
  "SUPER_ADMIN",
  "HOTEL_OWNER",
  "RECEPTIONIST",
  "HOUSEKEEPER",
]);
export type Role = z.infer<typeof roleSchema>;
