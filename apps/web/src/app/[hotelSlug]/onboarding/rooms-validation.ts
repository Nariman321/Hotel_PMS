/**
 * Hotel PMS — валидация шага ROOMS Onboarding_Wizard (task 9.4,
 * Req 18.8–18.11, Req 3.6).
 *
 * Чистый модуль без runtime-зависимостей (по образцу
 * `room-types-validation.ts`). Режим массового создания Room по диапазону
 * номеров:
 *   - `roomTypeId`  — ссылка на ранее созданный Room_Type тенанта (Req 18.8);
 *   - `rangeStart`/`rangeEnd` — целые границы диапазона номеров; длина
 *     диапазона `rangeEnd - rangeStart + 1` не превышает 200 (Req 18.8);
 *   - `floor`       — целое −5..200 (Req 18.8, переиспользуем границы Req 3.6).
 *
 * Номера комнат генерируются как десятичные строки `String(n)` для
 * каждого `n` из `[rangeStart, rangeEnd]`. Ограничение верхней границы
 * (8 цифр) гарантирует длину строки ≤ 10 символов (лимит `Room.number`,
 * `VarChar(10)`, Req 3.6).
 */

import type { Locale } from "@hotel-pms/shared";
import { z } from "zod";

import { ROOM_FLOOR_MAX, ROOM_FLOOR_MIN } from "../rooms/rooms/validation";

export { ROOM_FLOOR_MAX, ROOM_FLOOR_MIN } from "../rooms/rooms/validation";

/** Максимальная длина диапазона за одно массовое создание (Req 18.8). */
export const ROOM_RANGE_MAX = 200;

/**
 * Границы значения номера комнаты в режиме диапазона. Минимум 0,
 * максимум 99 999 999 (8 цифр) — так `String(rangeEnd)` укладывается в
 * `VarChar(10)` лимит `Room.number` (Req 3.6) с запасом.
 */
export const ROOM_NUMBER_VALUE_MIN = 0;
export const ROOM_NUMBER_VALUE_MAX = 99_999_999;

const integerInRange = (min: number, max: number) =>
  z.number().int().min(min).max(max);

/**
 * Базовая схема полей формы (без cross-field правил). Cross-field
 * проверки (`rangeStart <= rangeEnd`, длина ≤200) навешиваются
 * `.superRefine` ниже, чтобы привязать issue к нужному полю.
 */
const bulkRoomsShape = z.object({
  roomTypeId: z.string().uuid(),
  rangeStart: integerInRange(ROOM_NUMBER_VALUE_MIN, ROOM_NUMBER_VALUE_MAX),
  rangeEnd: integerInRange(ROOM_NUMBER_VALUE_MIN, ROOM_NUMBER_VALUE_MAX),
  floor: integerInRange(ROOM_FLOOR_MIN, ROOM_FLOOR_MAX),
});

export const bulkRoomsSchema = bulkRoomsShape.superRefine((value, ctx) => {
  if (value.rangeEnd < value.rangeStart) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["rangeEnd"],
      message: "Range end must be greater than or equal to range start.",
    });
    return;
  }
  const length = value.rangeEnd - value.rangeStart + 1;
  if (length > ROOM_RANGE_MAX) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["rangeEnd"],
      message: `Range length must not exceed ${ROOM_RANGE_MAX}.`,
    });
  }
});

export type BulkRoomsInput = z.infer<typeof bulkRoomsSchema>;

/** Поля формы шага ROOMS. */
export type BulkRoomsField = "roomTypeId" | "rangeStart" | "rangeEnd" | "floor";

/** Закрытый набор i18n-ключей ошибок шага ROOMS. */
export type BulkRoomsErrorKey =
  | "errors.onboarding.rooms.roomTypeInvalid"
  | "errors.onboarding.rooms.roomTypeNotFound"
  | "errors.onboarding.rooms.rangeStartInvalid"
  | "errors.onboarding.rooms.rangeEndInvalid"
  | "errors.onboarding.rooms.rangeTooLarge"
  | "errors.onboarding.rooms.floorInvalid"
  | "errors.onboarding.rooms.numbersTaken"
  | "errors.onboarding.rooms.roomLimitReached"
  | "errors.onboarding.rooms.needAtLeastOne"
  | "errors.onboarding.rooms.unknown";

export type BulkRoomsFieldErrors = Partial<
  Record<BulkRoomsField, BulkRoomsErrorKey>
>;

/** Резерв на ru (Req 12.13). */
export const ROOMS_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<BulkRoomsErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.onboarding.rooms.roomTypeInvalid": {
    ru: "Выберите категорию номера из списка.",
    kk: "Тізімнен бөлме санатын таңдаңыз.",
    en: "Choose a room type from the list.",
  },
  "errors.onboarding.rooms.roomTypeNotFound": {
    ru: "Категория номера не найдена или удалена. Обновите список и выберите другую.",
    kk: "Бөлме санаты табылмады немесе жойылған. Тізімді жаңартып, басқасын таңдаңыз.",
    en: "Room type not found or deleted. Refresh the list and choose another.",
  },
  "errors.onboarding.rooms.rangeStartInvalid": {
    ru: `Начало диапазона должно быть целым числом от ${ROOM_NUMBER_VALUE_MIN} до ${ROOM_NUMBER_VALUE_MAX}.`,
    kk: `Диапазон басы ${ROOM_NUMBER_VALUE_MIN}–${ROOM_NUMBER_VALUE_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Range start must be an integer between ${ROOM_NUMBER_VALUE_MIN} and ${ROOM_NUMBER_VALUE_MAX}.`,
  },
  "errors.onboarding.rooms.rangeEndInvalid": {
    ru: `Конец диапазона должен быть целым числом не меньше начала и от ${ROOM_NUMBER_VALUE_MIN} до ${ROOM_NUMBER_VALUE_MAX}.`,
    kk: `Диапазон соңы бастан кем емес және ${ROOM_NUMBER_VALUE_MIN}–${ROOM_NUMBER_VALUE_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Range end must be an integer ≥ start and between ${ROOM_NUMBER_VALUE_MIN} and ${ROOM_NUMBER_VALUE_MAX}.`,
  },
  "errors.onboarding.rooms.rangeTooLarge": {
    ru: `Диапазон не может превышать ${ROOM_RANGE_MAX} номеров за одно создание.`,
    kk: `Диапазон бір жасауда ${ROOM_RANGE_MAX} бөлмеден аспауы керек.`,
    en: `The range cannot exceed ${ROOM_RANGE_MAX} rooms per bulk creation.`,
  },
  "errors.onboarding.rooms.floorInvalid": {
    ru: `Этаж должен быть целым числом от ${ROOM_FLOOR_MIN} до ${ROOM_FLOOR_MAX}.`,
    kk: `Қабат ${ROOM_FLOOR_MIN}–${ROOM_FLOOR_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Floor must be an integer between ${ROOM_FLOOR_MIN} and ${ROOM_FLOOR_MAX}.`,
  },
  "errors.onboarding.rooms.numbersTaken": {
    ru: "Некоторые номера из диапазона уже существуют. Операция отменена целиком — измените диапазон.",
    kk: "Диапазондағы кейбір нөмірлер бұрыннан бар. Операция толық тоқтатылды — диапазонды өзгертіңіз.",
    en: "Some numbers in the range already exist. The operation was cancelled entirely — change the range.",
  },
  "errors.onboarding.rooms.roomLimitReached": {
    ru: "Создание превысит лимит номеров вашего тарифного плана. Уменьшите диапазон или перейдите на план с большим лимитом.",
    kk: "Жасау тарифтік жоспардың бөлме шегінен асады. Диапазонды азайтыңыз немесе шегі жоғары жоспарға ауысыңыз.",
    en: "This creation would exceed your plan's room limit. Reduce the range or upgrade to a higher-limit plan.",
  },
  "errors.onboarding.rooms.needAtLeastOne": {
    ru: "Создайте хотя бы один номер, чтобы продолжить.",
    kk: "Жалғастыру үшін кемінде бір бөлме жасаңыз.",
    en: "Create at least one room to continue.",
  },
  "errors.onboarding.rooms.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

export function localizeBulkRoomsError(
  key: BulkRoomsErrorKey,
  locale: Locale = ROOMS_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.onboarding.rooms.unknown"][ROOMS_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[ROOMS_FALLBACK_LOCALE];
}

function pathToFieldAndKey(
  path: ReadonlyArray<string | number>,
): { field: BulkRoomsField; key: BulkRoomsErrorKey } | null {
  const head = path[0];
  if (head === "roomTypeId") {
    return {
      field: "roomTypeId",
      key: "errors.onboarding.rooms.roomTypeInvalid",
    };
  }
  if (head === "rangeStart") {
    return {
      field: "rangeStart",
      key: "errors.onboarding.rooms.rangeStartInvalid",
    };
  }
  if (head === "rangeEnd") {
    return {
      field: "rangeEnd",
      key: "errors.onboarding.rooms.rangeEndInvalid",
    };
  }
  if (head === "floor") {
    return { field: "floor", key: "errors.onboarding.rooms.floorInvalid" };
  }
  return null;
}

export function fieldErrorsFromZod(error: z.ZodError): BulkRoomsFieldErrors {
  const errors: BulkRoomsFieldErrors = {};
  for (const issue of error.issues) {
    const mapped = pathToFieldAndKey(issue.path);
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

/**
 * Генерирует список номеров комнат (строки) для диапазона
 * `[rangeStart, rangeEnd]`. Предполагается, что диапазон уже прошёл
 * валидацию (start ≤ end, длина ≤ 200).
 */
export function roomNumbersForRange(
  rangeStart: number,
  rangeEnd: number,
): string[] {
  const numbers: string[] = [];
  for (let n = rangeStart; n <= rangeEnd; n += 1) {
    numbers.push(String(n));
  }
  return numbers;
}

/** Извлекает сырые значения формы ROOMS из FormData. */
export function rawBulkRoomsFromFormData(formData: FormData): {
  roomTypeId: unknown;
  rangeStart: unknown;
  rangeEnd: unknown;
  floor: unknown;
} {
  const toNumber = (key: string): unknown => {
    const raw = formData.get(key);
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      return trimmed === "" ? Number.NaN : Number(trimmed);
    }
    return raw;
  };

  return {
    roomTypeId: formData.get("roomTypeId"),
    rangeStart: toNumber("rangeStart"),
    rangeEnd: toNumber("rangeEnd"),
    floor: toNumber("floor"),
  };
}
