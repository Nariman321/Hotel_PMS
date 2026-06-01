/**
 * Hotel PMS — валидация параметров отчётов Reports_Service (task 11.1–11.6,
 * Req 15.4, 15.5, 15.11).
 *
 * Чистый модуль без runtime-зависимостей: валидирует диапазон дат
 * (≤366 календарных дней, начало ≤ конец, валидные ISO-даты) и группировку
 * `DAY | MONTH` для OCCUPANCY / ADR_REVPAR / DAILY_REVENUE, а также
 * интервал SHIFT_REPORT (≤48 часов). Используется Server Actions/RSC
 * отчётов и тестами.
 */

import { type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/** Максимум календарных дней в диапазоне отчёта (Req 15.4). */
export const REPORT_RANGE_MAX_DAYS = 366;

/** Максимум длительности смены в часах (Req 15.10, 15.11). */
export const SHIFT_MAX_HOURS = 48;

/** Группировка периодов (Req 15.4). */
export const REPORT_GROUPING = ["DAY", "MONTH"] as const;
export type ReportGrouping = (typeof REPORT_GROUPING)[number];
export const reportGroupingSchema = z.enum(REPORT_GROUPING);

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Проверка, что строка — валидная григорианская дата `YYYY-MM-DD`. */
export function isValidIsoDate(s: string): boolean {
  if (!ISO_DATE_REGEX.test(s)) {
    return false;
  }
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const MS_PER_DAY = 86_400_000;

/** UTC-midnight Date из ISO-даты. */
export function isoDateToUtc(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Целое число календарных дней между двумя ISO-датами (toIso - fromIso). */
export function daysBetweenIso(fromIso: string, toIso: string): number {
  return Math.round(
    (isoDateToUtc(toIso).getTime() - isoDateToUtc(fromIso).getTime()) /
      MS_PER_DAY,
  );
}

/** Результат валидации диапазона дат отчёта. */
export type RangeValidation =
  | { readonly ok: true; readonly fromIso: string; readonly toIso: string }
  | { readonly ok: false; readonly error: ReportErrorKey };

/**
 * Валидирует диапазон дат отчёта (Req 15.4, 15.5):
 *   - обе даты — валидные ISO-даты;
 *   - начало ≤ конец;
 *   - длина (включительно) ≤ 366 дней.
 */
export function validateDateRange(
  fromIso: string,
  toIso: string,
): RangeValidation {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) {
    return { ok: false, error: "errors.reports.dateInvalid" };
  }
  const delta = daysBetweenIso(fromIso, toIso);
  if (delta < 0) {
    return { ok: false, error: "errors.reports.rangeInvalid" };
  }
  // Включительно: число дней = delta + 1; лимит 366.
  if (delta + 1 > REPORT_RANGE_MAX_DAYS) {
    return { ok: false, error: "errors.reports.rangeTooLong" };
  }
  return { ok: true, fromIso, toIso };
}

/** Результат валидации интервала смены (Req 15.10, 15.11). */
export type ShiftValidation =
  | { readonly ok: true; readonly fromMs: number; readonly toMs: number }
  | { readonly ok: false; readonly error: ReportErrorKey };

/**
 * Валидирует интервал смены (Req 15.11): начало строго < конца и длина
 * не более 48 часов. Принимает ISO datetime-строки.
 */
export function validateShiftInterval(
  fromIso: string,
  toIso: string,
): ShiftValidation {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return { ok: false, error: "errors.reports.dateInvalid" };
  }
  if (fromMs >= toMs) {
    return { ok: false, error: "errors.reports.shiftInvalid" };
  }
  if (toMs - fromMs > SHIFT_MAX_HOURS * 60 * 60 * 1000) {
    return { ok: false, error: "errors.reports.shiftTooLong" };
  }
  return { ok: true, fromMs, toMs };
}

/** Закрытый набор i18n-ключей ошибок отчётов. */
export type ReportErrorKey =
  | "errors.reports.dateInvalid"
  | "errors.reports.rangeInvalid"
  | "errors.reports.rangeTooLong"
  | "errors.reports.shiftInvalid"
  | "errors.reports.shiftTooLong"
  | "errors.reports.forbidden"
  | "errors.reports.unknown";

export const REPORT_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<ReportErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.reports.dateInvalid": {
    ru: "Укажите корректные даты в формате ГГГГ-ММ-ДД.",
    kk: "Күндерді ЖЖЖЖ-АА-КК пішімінде дұрыс көрсетіңіз.",
    en: "Provide valid dates in YYYY-MM-DD format.",
  },
  "errors.reports.rangeInvalid": {
    ru: "Дата начала не может быть позже даты окончания.",
    kk: "Басталу күні аяқталу күнінен кеш болмауы керек.",
    en: "The start date cannot be later than the end date.",
  },
  "errors.reports.rangeTooLong": {
    ru: `Диапазон отчёта не может превышать ${REPORT_RANGE_MAX_DAYS} календарных дней.`,
    kk: `Есеп диапазоны ${REPORT_RANGE_MAX_DAYS} күнтізбелік күннен аспауы керек.`,
    en: `The report range cannot exceed ${REPORT_RANGE_MAX_DAYS} calendar days.`,
  },
  "errors.reports.shiftInvalid": {
    ru: "Время начала смены должно быть раньше времени окончания.",
    kk: "Ауысым басталу уақыты аяқталу уақытынан ерте болуы керек.",
    en: "The shift start must be before the shift end.",
  },
  "errors.reports.shiftTooLong": {
    ru: `Интервал смены не может превышать ${SHIFT_MAX_HOURS} часов.`,
    kk: `Ауысым аралығы ${SHIFT_MAX_HOURS} сағаттан аспауы керек.`,
    en: `The shift interval cannot exceed ${SHIFT_MAX_HOURS} hours.`,
  },
  "errors.reports.forbidden": {
    ru: "У вас нет доступа к отчётам этого отеля.",
    kk: "Бұл қонақүйдің есептеріне қол жеткізу рұқсатыңыз жоқ.",
    en: "You do not have access to this hotel's reports.",
  },
  "errors.reports.unknown": {
    ru: "Не удалось построить отчёт. Попробуйте позже.",
    kk: "Есепті құру мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not build the report. Please try again later.",
  },
};

export function localizeReportError(
  key: ReportErrorKey,
  locale: Locale = REPORT_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.reports.unknown"][REPORT_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[REPORT_FALLBACK_LOCALE];
}

/** Разворачивает диапазон в список Stay_Date (ISO) включительно. */
export function expandDateRange(fromIso: string, toIso: string): string[] {
  const out: string[] = [];
  const span = daysBetweenIso(fromIso, toIso);
  const start = isoDateToUtc(fromIso);
  for (let i = 0; i <= span; i += 1) {
    out.push(
      new Date(start.getTime() + i * MS_PER_DAY).toISOString().slice(0, 10),
    );
  }
  return out;
}
