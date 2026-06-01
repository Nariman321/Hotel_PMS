/**
 * Hotel PMS — валидация шага ROOM_TYPES Onboarding_Wizard (task 9.3,
 * Req 18.7, Req 3.2).
 *
 * Чистый модуль без runtime-зависимостей (по образцу
 * `hotel-profile-validation.ts`). Отличие от обычного CRUD Room_Type
 * (task 3.1): на шаге онбординга допускается заполнение названия (и
 * описания) ТОЛЬКО на ОДНОМ из поддерживаемых языков (Req 18.7), с
 * возможностью дозаполнить остальные языки после визарда. Поэтому здесь
 * вместо «ru обязателен» (Req 3.4) — выбор языка `nameLocale` + одно
 * название на этом языке.
 *
 * Атрибуты Room_Type (Req 3.2) переиспользуются из основного валидатора:
 * `roomTypeCodeSchema`, `roomTypeCapacitySchema`, `bedTypeSchema` и
 * лимиты длины — единый источник правды.
 */

import { localeSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

import {
  ROOM_TYPE_CODE_MAX,
  ROOM_TYPE_CODE_MIN,
  ROOM_TYPE_DESCRIPTION_MAX,
  ROOM_TYPE_NAME_MAX,
  bedTypeSchema,
  roomTypeCapacitySchema,
  roomTypeCodeSchema,
} from "../rooms/room-types/validation";

export {
  ROOM_TYPE_BED_TYPES,
  ROOM_TYPE_CAPACITY_MAX,
  ROOM_TYPE_CAPACITY_MIN,
  ROOM_TYPE_CODE_MAX,
  ROOM_TYPE_NAME_MAX,
  type RoomTypeBedType,
} from "../rooms/room-types/validation";

/**
 * Схема создания Room_Type на шаге онбординга. Имя — единственная строка
 * на выбранном языке `nameLocale` (Req 18.7). Описание опционально и
 * относится к тому же языку.
 *
 *   - `name`        — 1..100, обязательно (Req 3.2 / 18.7);
 *   - `nameLocale`  — ru | kk | en — язык, на котором заполнено название;
 *   - `description` — 0..500, опционально, на том же языке;
 *   - `code`, `baseCapacity`, `bedType` — как в Req 3.2.
 */
export const onboardingRoomTypeSchema = z.object({
  code: roomTypeCodeSchema,
  nameLocale: localeSchema,
  name: z.string().trim().min(1).max(ROOM_TYPE_NAME_MAX),
  description: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== "string") {
        return undefined;
      }
      const trimmed = v.trim();
      return trimmed.length === 0 ? undefined : trimmed;
    })
    .pipe(z.string().min(1).max(ROOM_TYPE_DESCRIPTION_MAX).optional()),
  baseCapacity: roomTypeCapacitySchema,
  bedType: bedTypeSchema,
});

export type OnboardingRoomTypeInput = z.infer<typeof onboardingRoomTypeSchema>;

/** Поля формы шага ROOM_TYPES. */
export type OnboardingRoomTypeField =
  | "code"
  | "nameLocale"
  | "name"
  | "description"
  | "baseCapacity"
  | "bedType";

/** Закрытый набор i18n-ключей ошибок шага ROOM_TYPES. */
export type OnboardingRoomTypeErrorKey =
  | "errors.onboarding.roomType.codeInvalid"
  | "errors.onboarding.roomType.codeTaken"
  | "errors.onboarding.roomType.nameInvalid"
  | "errors.onboarding.roomType.nameLocaleInvalid"
  | "errors.onboarding.roomType.descriptionInvalid"
  | "errors.onboarding.roomType.capacityInvalid"
  | "errors.onboarding.roomType.bedTypeInvalid"
  | "errors.onboarding.roomType.needAtLeastOne"
  | "errors.onboarding.roomType.unknown";

export type OnboardingRoomTypeFieldErrors = Partial<
  Record<OnboardingRoomTypeField, OnboardingRoomTypeErrorKey>
>;

/** Резерв на ru (Req 12.13). */
export const ROOM_TYPE_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<OnboardingRoomTypeErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.onboarding.roomType.codeInvalid": {
    ru: `Код категории должен содержать ${ROOM_TYPE_CODE_MIN}–${ROOM_TYPE_CODE_MAX} символов: только A–Z, 0–9 и подчёркивание.`,
    kk: `Санат коды ${ROOM_TYPE_CODE_MIN}–${ROOM_TYPE_CODE_MAX} таңбадан тұруы керек: тек A–Z, 0–9 және астын сызу.`,
    en: `Room type code must be ${ROOM_TYPE_CODE_MIN}–${ROOM_TYPE_CODE_MAX} characters: uppercase A–Z, digits 0–9 and underscore only.`,
  },
  "errors.onboarding.roomType.codeTaken": {
    ru: "Категория с таким кодом уже существует. Выберите другой код.",
    kk: "Бұл кодпен санат бар. Басқа кодты таңдаңыз.",
    en: "A room type with this code already exists. Choose a different code.",
  },
  "errors.onboarding.roomType.nameInvalid": {
    ru: `Введите название категории (до ${ROOM_TYPE_NAME_MAX} символов).`,
    kk: `Санат атауын енгізіңіз (${ROOM_TYPE_NAME_MAX} таңбаға дейін).`,
    en: `Enter the room type name (up to ${ROOM_TYPE_NAME_MAX} characters).`,
  },
  "errors.onboarding.roomType.nameLocaleInvalid": {
    ru: "Выберите язык названия: русский, казахский или английский.",
    kk: "Атау тілін таңдаңыз: орыс, қазақ немесе ағылшын.",
    en: "Select the name language: Russian, Kazakh or English.",
  },
  "errors.onboarding.roomType.descriptionInvalid": {
    ru: `Описание не должно превышать ${ROOM_TYPE_DESCRIPTION_MAX} символов.`,
    kk: `Сипаттама ${ROOM_TYPE_DESCRIPTION_MAX} таңбадан аспауы керек.`,
    en: `Description must not exceed ${ROOM_TYPE_DESCRIPTION_MAX} characters.`,
  },
  "errors.onboarding.roomType.capacityInvalid": {
    ru: "Базовая вместимость должна быть целым числом от 1 до 10.",
    kk: "Базалық сыйымдылық 1–10 аралығындағы бүтін сан болуы керек.",
    en: "Base capacity must be an integer between 1 and 10.",
  },
  "errors.onboarding.roomType.bedTypeInvalid": {
    ru: "Выберите тип кровати из списка.",
    kk: "Тізімнен төсек түрін таңдаңыз.",
    en: "Choose a bed type from the list.",
  },
  "errors.onboarding.roomType.needAtLeastOne": {
    ru: "Создайте хотя бы одну категорию номеров, чтобы продолжить.",
    kk: "Жалғастыру үшін кемінде бір бөлме санатын жасаңыз.",
    en: "Create at least one room type to continue.",
  },
  "errors.onboarding.roomType.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

export function localizeOnboardingRoomTypeError(
  key: OnboardingRoomTypeErrorKey,
  locale: Locale = ROOM_TYPE_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.onboarding.roomType.unknown"][
      ROOM_TYPE_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[ROOM_TYPE_FALLBACK_LOCALE];
}

function errorKeyForField(
  field: OnboardingRoomTypeField,
): OnboardingRoomTypeErrorKey {
  switch (field) {
    case "code":
      return "errors.onboarding.roomType.codeInvalid";
    case "nameLocale":
      return "errors.onboarding.roomType.nameLocaleInvalid";
    case "name":
      return "errors.onboarding.roomType.nameInvalid";
    case "description":
      return "errors.onboarding.roomType.descriptionInvalid";
    case "baseCapacity":
      return "errors.onboarding.roomType.capacityInvalid";
    case "bedType":
      return "errors.onboarding.roomType.bedTypeInvalid";
  }
}

export function fieldErrorsFromZod(
  error: z.ZodError,
): OnboardingRoomTypeFieldErrors {
  const errors: OnboardingRoomTypeFieldErrors = {};
  const allowed = new Set<OnboardingRoomTypeField>([
    "code",
    "nameLocale",
    "name",
    "description",
    "baseCapacity",
    "bedType",
  ]);
  for (const issue of error.issues) {
    const head = issue.path[0];
    if (
      typeof head !== "string" ||
      !allowed.has(head as OnboardingRoomTypeField)
    ) {
      continue;
    }
    const field = head as OnboardingRoomTypeField;
    if (errors[field] !== undefined) {
      continue;
    }
    errors[field] = errorKeyForField(field);
  }
  return errors;
}

/** Извлекает сырые значения формы ROOM_TYPES из FormData. */
export function rawOnboardingRoomTypeFromFormData(formData: FormData): {
  code: unknown;
  nameLocale: unknown;
  name: unknown;
  description: unknown;
  baseCapacity: unknown;
  bedType: unknown;
} {
  const capacityRaw = formData.get("baseCapacity");
  let baseCapacity: unknown = capacityRaw;
  if (typeof capacityRaw === "string") {
    const trimmed = capacityRaw.trim();
    baseCapacity = trimmed === "" ? Number.NaN : Number(trimmed);
  }

  return {
    code: formData.get("code"),
    nameLocale: formData.get("nameLocale"),
    name: formData.get("name"),
    description: formData.get("description"),
    baseCapacity,
    bedType: formData.get("bedType"),
  };
}
