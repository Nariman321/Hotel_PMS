import { type Locale } from "@hotel-pms/shared";

/**
 * Hotel PMS — цветовая кодировка и подписи Reservation_Status для
 * Booking_Grid (task 4.6, Req 4.5; PROVISIONAL-индикатор — Req 5.14).
 *
 * Каждый статус — отдельный цветовой код; пары подобраны так, чтобы
 * текст на фоне блока проходил контраст WCAG AA (Req 4.5). Подписи
 * локализованы (ru/kk/en) с fallback на ru (Req 12.13).
 */

export type ReservationStatus =
  | "PROVISIONAL"
  | "BOOKED"
  | "CHECKED_IN"
  | "CHECKED_OUT"
  | "CANCELLED"
  | "NO_SHOW";

/** Tailwind-классы фона/текста на блок Reservation (контраст ≥ AA). */
export const STATUS_BLOCK_CLASS: Record<ReservationStatus, string> = {
  // Жёлтый фон + тёмный текст — «ожидает подтверждения» (Req 5.14).
  PROVISIONAL: "bg-amber-300 text-amber-950 border border-amber-500",
  BOOKED: "bg-blue-600 text-white",
  CHECKED_IN: "bg-emerald-600 text-white",
  CHECKED_OUT: "bg-slate-500 text-white",
  CANCELLED: "bg-rose-200 text-rose-900 line-through",
  NO_SHOW: "bg-zinc-700 text-white",
};

const STATUS_LABELS: Record<ReservationStatus, Record<Locale, string>> = {
  PROVISIONAL: {
    ru: "Ожидает подтверждения",
    kk: "Растауды күтуде",
    en: "Awaiting confirmation",
  },
  BOOKED: { ru: "Забронировано", kk: "Брондалған", en: "Booked" },
  CHECKED_IN: { ru: "Заселён", kk: "Тіркелген", en: "Checked in" },
  CHECKED_OUT: { ru: "Выселен", kk: "Шығып кеткен", en: "Checked out" },
  CANCELLED: { ru: "Отменено", kk: "Болдырылмаған", en: "Cancelled" },
  NO_SHOW: { ru: "Неявка", kk: "Келмеген", en: "No-show" },
};

/** Локализованная подпись статуса с fallback на ru (Req 12.13). */
export function statusLabel(
  status: ReservationStatus,
  locale: Locale = "ru",
): string {
  const entry = STATUS_LABELS[status];
  if (!entry) {
    return status;
  }
  return entry[locale] ?? entry.ru;
}

/** Все статусы в порядке отображения легенды. */
export const RESERVATION_STATUS_ORDER: readonly ReservationStatus[] = [
  "PROVISIONAL",
  "BOOKED",
  "CHECKED_IN",
  "CHECKED_OUT",
  "NO_SHOW",
  "CANCELLED",
];
