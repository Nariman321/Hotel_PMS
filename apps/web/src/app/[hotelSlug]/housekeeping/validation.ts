import { housekeepingStatusSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/**
 * Hotel PMS — validation + i18n для Housekeeping (tasks 7.2–7.5).
 *
 * Чистый модуль: zod-схема перехода Housekeeping_Status + правила
 * допустимости перехода по роли (чистая логика, тестируется без БД) +
 * локализация ошибок (fallback на ru, Req 12.13).
 *
 * Правила (Req 10.2, 10.3, 10.4, 10.5):
 *   - значение нового статуса ∈ {CLEAN, DIRTY, INSPECTED, OUT_OF_ORDER}
 *     (Req 10.5; иначе schema-отказ);
 *   - HOUSEKEEPER: может ставить только CLEAN/DIRTY/INSPECTED и только
 *     если текущий статус Room ≠ OUT_OF_ORDER (Req 10.2, 10.3);
 *   - HOTEL_OWNER: может ставить любой статус, включая OUT_OF_ORDER, и
 *     менять Room в OUT_OF_ORDER (Req 10.4). RECEPTIONIST — не управляет
 *     уборкой (Req 2.7 не даёт ему housekeeping; допускаем как owner-
 *     эквивалент только OWNER здесь; RECEPTIONIST не входит).
 */

export type HousekeepingStatus = z.infer<typeof housekeepingStatusSchema>;

export const ALL_HOUSEKEEPING_STATUSES: readonly HousekeepingStatus[] = [
  "CLEAN",
  "DIRTY",
  "INSPECTED",
  "OUT_OF_ORDER",
];

/** Статусы, доступные роли HOUSEKEEPER для установки (Req 10.2). */
export const HOUSEKEEPER_ALLOWED_STATUSES: readonly HousekeepingStatus[] = [
  "CLEAN",
  "DIRTY",
  "INSPECTED",
];

/** Схема входа смены статуса (Req 10.5: значение из enum). */
export const changeHousekeepingSchema = z.object({
  roomId: z.string().uuid(),
  status: housekeepingStatusSchema,
});
export type ChangeHousekeepingInput = z.infer<typeof changeHousekeepingSchema>;

/** Роли, релевантные для решения о смене статуса уборки. */
export type HousekeepingRole =
  | "HOTEL_OWNER"
  | "RECEPTIONIST"
  | "HOUSEKEEPER"
  | "SUPER_ADMIN";

export type HousekeepingErrorKey =
  | "errors.housekeeping.statusInvalid"
  | "errors.housekeeping.outOfOrderForbidden"
  | "errors.housekeeping.roomLocked"
  | "errors.housekeeping.roomNotFound"
  | "errors.housekeeping.forbidden"
  | "errors.housekeeping.unknown";

/**
 * Чистое решение о допустимости перехода (Req 10.2–10.4). Возвращает
 * `null`, если переход разрешён, иначе — ключ ошибки.
 *
 * @param role        роль текущего пользователя.
 * @param currentStatus текущий Housekeeping_Status Room.
 * @param nextStatus  целевой Housekeeping_Status.
 */
export function evaluateHousekeepingTransition(
  role: HousekeepingRole,
  currentStatus: HousekeepingStatus,
  nextStatus: HousekeepingStatus,
): HousekeepingErrorKey | null {
  // HOTEL_OWNER: полный доступ, включая OUT_OF_ORDER (Req 10.4).
  if (role === "HOTEL_OWNER") {
    return null;
  }
  // Только HOUSEKEEPER (и владелец выше) управляет уборкой.
  if (role !== "HOUSEKEEPER") {
    return "errors.housekeeping.forbidden";
  }
  // HOUSEKEEPER не может ставить OUT_OF_ORDER (Req 10.3).
  if (nextStatus === "OUT_OF_ORDER") {
    return "errors.housekeeping.outOfOrderForbidden";
  }
  // HOUSEKEEPER не может менять Room, который в OUT_OF_ORDER (Req 10.3).
  if (currentStatus === "OUT_OF_ORDER") {
    return "errors.housekeeping.roomLocked";
  }
  // Остальные значения (CLEAN/DIRTY/INSPECTED) допустимы (Req 10.2).
  return null;
}

export const HOUSEKEEPING_FALLBACK_LOCALE: Locale = "ru";

const HOUSEKEEPING_MESSAGES: Readonly<
  Record<HousekeepingErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.housekeeping.statusInvalid": {
    ru: "Недопустимое значение статуса уборки.",
    kk: "Тазалау күйінің жарамсыз мәні.",
    en: "Invalid housekeeping status value.",
  },
  "errors.housekeeping.outOfOrderForbidden": {
    ru: "Статус «не в строю» может установить только владелец отеля.",
    kk: "«Істен шыққан» күйін тек қонақүй иесі қоя алады.",
    en: "Only the hotel owner can set the OUT_OF_ORDER status.",
  },
  "errors.housekeeping.roomLocked": {
    ru: "Номер находится в статусе «не в строю». Изменить его может только владелец отеля.",
    kk: "Бөлме «істен шыққан» күйінде. Оны тек қонақүй иесі өзгерте алады.",
    en: "The room is OUT_OF_ORDER. Only the hotel owner can change it.",
  },
  "errors.housekeeping.roomNotFound": {
    ru: "Номер не найден.",
    kk: "Бөлме табылмады.",
    en: "Room not found.",
  },
  "errors.housekeeping.forbidden": {
    ru: "Недостаточно прав для изменения статуса уборки.",
    kk: "Тазалау күйін өзгертуге құқығыңыз жеткіліксіз.",
    en: "You do not have permission to change the housekeeping status.",
  },
  "errors.housekeeping.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/** Локализует ключ ошибки housekeeping (fallback на ru, Req 12.13). */
export function localizeHousekeepingError(
  key: HousekeepingErrorKey,
  locale: Locale = HOUSEKEEPING_FALLBACK_LOCALE,
): string {
  const entry = HOUSEKEEPING_MESSAGES[key];
  if (!entry) {
    return HOUSEKEEPING_MESSAGES["errors.housekeeping.unknown"][
      HOUSEKEEPING_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[HOUSEKEEPING_FALLBACK_LOCALE];
}
