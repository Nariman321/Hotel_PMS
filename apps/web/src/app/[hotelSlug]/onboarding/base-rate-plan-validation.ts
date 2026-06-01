/**
 * Hotel PMS — валидация шага BASE_RATE_PLAN Onboarding_Wizard (task 9.5,
 * Req 18.12, Req 8.1).
 *
 * Чистый модуль без runtime-зависимостей (по образцу
 * `base-*-validation.ts`). На шаге онбординга создаётся базовый Rate_Plan
 * с фиксированной ценой за ночь, охватывающий не менее 365 календарных
 * дней и начинающийся не позднее текущей даты в часовом поясе тенанта
 * (Req 18.12).
 *
 * Разрешение конфликта с Req 8.2 (где длина Rate_Plan ≤ 365 календарных
 * дней). Пересечение двух ограничений «≥365» (Req 18.12) и «≤365»
 * (Req 8.2) даёт ровно 365 календарных дней. Поэтому шаг создаёт план
 * фиксированной длины РОВНО 365 дней: пользователь задаёт дату начала и
 * цену, а `validTo` вычисляется как `validFrom + 364 дня` (365 дней
 * включительно обеих границ). Это удовлетворяет обоим требованиям
 * одновременно и снимает с пользователя ручной подбор корректного
 * диапазона.
 *
 * Поля формы:
 *   - `roomTypeId`    — ссылка на Room_Type тенанта (Req 8.1);
 *   - `name`          — название тарифа 1..120 (Req 8.1);
 *   - `validFrom`     — ISO-дата начала, ≤ сегодня в TZ тенанта (Req 18.12);
 *   - `pricePerNight` — KZT [0.01, 999 999 999.99], 2 знака (Req 8.1).
 */

import { positiveKztSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

import {
  RATE_PLAN_NAME_MAX,
  RATE_PLAN_NAME_MIN,
  daysBetweenIsoDates,
  isoDateToUtcDate,
  ratePlanDateSchema,
  ratePlanNameSchema,
} from "../rates/validation";

export {
  RATE_PLAN_NAME_MAX,
  RATE_PLAN_NAME_MIN,
  isoDateToUtcDate,
} from "../rates/validation";

/** Длительность базового тарифа в днях (включительно обеих границ). */
export const BASE_RATE_PLAN_SPAN_DAYS = 365;
/** Дельта между validFrom и validTo (364 дня = 365 календарных дней). */
export const BASE_RATE_PLAN_DAY_DELTA = BASE_RATE_PLAN_SPAN_DAYS - 1;

/**
 * Вычисляет `validTo` (ISO) как `validFrom + 364 дня` — фиксированный
 * 365-дневный диапазон (Req 18.12 ∩ Req 8.2).
 */
export function deriveValidToIso(validFromIso: string): string {
  const from = isoDateToUtcDate(validFromIso);
  const to = new Date(from.getTime() + BASE_RATE_PLAN_DAY_DELTA * 86_400_000);
  return to.toISOString().slice(0, 10);
}

/**
 * Базовая схема без cross-field правила «validFrom ≤ today». Проверка
 * «не позднее текущей даты» делается на сервере с TZ тенанта (там
 * известен `todayIso`), потому что чистая схема не знает часового пояса.
 */
export const baseRatePlanSchema = z.object({
  roomTypeId: z.string().uuid(),
  name: ratePlanNameSchema,
  validFrom: ratePlanDateSchema,
  pricePerNight: positiveKztSchema,
});

export type BaseRatePlanInput = z.infer<typeof baseRatePlanSchema>;

/**
 * Проверяет, что `validFromIso` не позднее `todayIso` (обе — ISO-даты в
 * TZ тенанта). Req 18.12: диапазон начинается не позднее текущей даты.
 */
export function isStartNotAfterToday(
  validFromIso: string,
  todayIso: string,
): boolean {
  return daysBetweenIsoDates(validFromIso, todayIso) >= 0;
}

/** Поля формы шага BASE_RATE_PLAN. */
export type BaseRatePlanField =
  | "roomTypeId"
  | "name"
  | "validFrom"
  | "pricePerNight";

/** Закрытый набор i18n-ключей ошибок шага BASE_RATE_PLAN. */
export type BaseRatePlanErrorKey =
  | "errors.onboarding.ratePlan.roomTypeInvalid"
  | "errors.onboarding.ratePlan.roomTypeNotFound"
  | "errors.onboarding.ratePlan.nameInvalid"
  | "errors.onboarding.ratePlan.dateInvalid"
  | "errors.onboarding.ratePlan.startInFuture"
  | "errors.onboarding.ratePlan.priceInvalid"
  | "errors.onboarding.ratePlan.priceOutOfRange"
  | "errors.onboarding.ratePlan.needAtLeastOne"
  | "errors.onboarding.ratePlan.unknown";

export type BaseRatePlanFieldErrors = Partial<
  Record<BaseRatePlanField, BaseRatePlanErrorKey>
>;

/** Резерв на ru (Req 12.13). */
export const RATE_PLAN_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<BaseRatePlanErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.onboarding.ratePlan.roomTypeInvalid": {
    ru: "Выберите категорию номера из списка.",
    kk: "Тізімнен бөлме санатын таңдаңыз.",
    en: "Choose a room type from the list.",
  },
  "errors.onboarding.ratePlan.roomTypeNotFound": {
    ru: "Категория номера не найдена или удалена. Обновите список и выберите другую.",
    kk: "Бөлме санаты табылмады немесе жойылған. Тізімді жаңартып, басқасын таңдаңыз.",
    en: "Room type not found or deleted. Refresh the list and choose another.",
  },
  "errors.onboarding.ratePlan.nameInvalid": {
    ru: `Введите название тарифа от ${RATE_PLAN_NAME_MIN} до ${RATE_PLAN_NAME_MAX} символов.`,
    kk: `Тариф атауын ${RATE_PLAN_NAME_MIN}–${RATE_PLAN_NAME_MAX} таңба аралығында енгізіңіз.`,
    en: `Enter a rate plan name between ${RATE_PLAN_NAME_MIN} and ${RATE_PLAN_NAME_MAX} characters.`,
  },
  "errors.onboarding.ratePlan.dateInvalid": {
    ru: "Введите валидную календарную дату в формате ГГГГ-ММ-ДД.",
    kk: "Күнтізбелік күнді ЖЖЖЖ-АА-КК пішімінде енгізіңіз.",
    en: "Enter a valid calendar date in YYYY-MM-DD format.",
  },
  "errors.onboarding.ratePlan.startInFuture": {
    ru: "Дата начала тарифа должна быть не позднее сегодняшней даты.",
    kk: "Тарифтің басталу күні бүгінгі күннен кеш болмауы керек.",
    en: "The rate plan start date must be no later than today.",
  },
  "errors.onboarding.ratePlan.priceInvalid": {
    ru: "Введите цену в формате `123` или `123.45` (до 9 цифр целой части, до двух знаков после запятой).",
    kk: "Бағаны `123` немесе `123.45` пішімінде енгізіңіз (бүтін бөлік 9 саннан аспауы тиіс, ондық белгілеріне дейін).",
    en: "Enter the price as `123` or `123.45` (up to 9 integer digits, up to 2 decimals).",
  },
  "errors.onboarding.ratePlan.priceOutOfRange": {
    ru: "Цена должна быть в диапазоне от 0.01 до 999 999 999.99 ₸ включительно.",
    kk: "Баға 0.01-ден 999 999 999.99 ₸-ге дейін болуы керек.",
    en: "Price must be between 0.01 and 999 999 999.99 ₸ inclusive.",
  },
  "errors.onboarding.ratePlan.needAtLeastOne": {
    ru: "Создайте хотя бы один базовый тариф, чтобы продолжить.",
    kk: "Жалғастыру үшін кемінде бір базалық тариф жасаңыз.",
    en: "Create at least one base rate plan to continue.",
  },
  "errors.onboarding.ratePlan.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

export function localizeBaseRatePlanError(
  key: BaseRatePlanErrorKey,
  locale: Locale = RATE_PLAN_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.onboarding.ratePlan.unknown"][
      RATE_PLAN_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[RATE_PLAN_FALLBACK_LOCALE];
}

function pathToFieldAndKey(
  issue: z.ZodIssue,
): { field: BaseRatePlanField; key: BaseRatePlanErrorKey } | null {
  const head = issue.path[0];
  if (head === "roomTypeId") {
    return {
      field: "roomTypeId",
      key: "errors.onboarding.ratePlan.roomTypeInvalid",
    };
  }
  if (head === "name") {
    return { field: "name", key: "errors.onboarding.ratePlan.nameInvalid" };
  }
  if (head === "validFrom") {
    return {
      field: "validFrom",
      key: "errors.onboarding.ratePlan.dateInvalid",
    };
  }
  if (head === "pricePerNight") {
    if (issue.code === z.ZodIssueCode.custom) {
      return {
        field: "pricePerNight",
        key: "errors.onboarding.ratePlan.priceOutOfRange",
      };
    }
    return {
      field: "pricePerNight",
      key: "errors.onboarding.ratePlan.priceInvalid",
    };
  }
  return null;
}

export function fieldErrorsFromZod(error: z.ZodError): BaseRatePlanFieldErrors {
  const errors: BaseRatePlanFieldErrors = {};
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

/** Извлекает сырые значения формы BASE_RATE_PLAN из FormData. */
export function rawBaseRatePlanFromFormData(formData: FormData): {
  roomTypeId: unknown;
  name: unknown;
  validFrom: unknown;
  pricePerNight: unknown;
} {
  const price = formData.get("pricePerNight");
  return {
    roomTypeId: formData.get("roomTypeId"),
    name: formData.get("name"),
    validFrom: formData.get("validFrom"),
    pricePerNight: typeof price === "string" ? price.trim() : price,
  };
}
