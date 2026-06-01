import { type Locale } from "@hotel-pms/shared";

import { type ReservationChangeType } from "./change-log";

/**
 * Hotel PMS — локализованные подписи типов изменения Reservation для
 * карточки брони (task 4.10, Req 5.12, 12.13).
 *
 * Чистый модуль: переводит `ReservationChangeType` в человекочитаемую
 * подпись на ru/kk/en с fallback на ru. Используется в истории
 * изменений на `/{hotelSlug}/reservations/[id]`.
 */

const CHANGE_LABELS: Record<ReservationChangeType, Record<Locale, string>> = {
  CREATE: { ru: "Создано", kk: "Жасалды", en: "Created" },
  UPDATE_DATES: {
    ru: "Изменены даты",
    kk: "Күндер өзгертілді",
    en: "Dates changed",
  },
  UPDATE_ROOM: {
    ru: "Изменён номер",
    kk: "Бөлме өзгертілді",
    en: "Room changed",
  },
  UPDATE_GUEST: {
    ru: "Изменён гость",
    kk: "Қонақ өзгертілді",
    en: "Guest changed",
  },
  UPDATE_NOTES: {
    ru: "Изменены примечания",
    kk: "Ескертпелер өзгертілді",
    en: "Notes changed",
  },
  CANCEL: { ru: "Отменено", kk: "Болдырылмады", en: "Cancelled" },
  CHECK_IN: { ru: "Заселение", kk: "Тіркелу", en: "Check-in" },
  CHECK_OUT: { ru: "Выселение", kk: "Шығу", en: "Check-out" },
  MARK_NO_SHOW: {
    ru: "Отмечено как неявка",
    kk: "Келмеу деп белгіленді",
    en: "Marked no-show",
  },
  CONFIRM: { ru: "Подтверждено", kk: "Расталды", en: "Confirmed" },
  EXPIRE: { ru: "Истекло", kk: "Мерзімі бітті", en: "Expired" },
  REOPEN_FOLIO: {
    ru: "Фолио переоткрыт",
    kk: "Фолио қайта ашылды",
    en: "Folio reopened",
  },
  ADD_CHARGE: {
    ru: "Добавлено начисление",
    kk: "Есептеу қосылды",
    en: "Charge added",
  },
  REVERSE_CHARGE: {
    ru: "Сторно начисления",
    kk: "Есептеу сторноланды",
    en: "Charge reversed",
  },
  REVERSE_PAYMENT: {
    ru: "Сторно оплаты",
    kk: "Төлем сторноланды",
    en: "Payment reversed",
  },
};

/** Локализованная подпись типа изменения с fallback на ru (Req 12.13). */
export function changeTypeLabel(
  changeType: string,
  locale: Locale = "ru",
): string {
  const entry = CHANGE_LABELS[changeType as ReservationChangeType];
  if (!entry) {
    return changeType;
  }
  return entry[locale] ?? entry.ru;
}
