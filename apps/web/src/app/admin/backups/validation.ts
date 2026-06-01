/**
 * Hotel PMS — валидация фильтров журнала бэкапов `/admin/backups`
 * (task 16.6, Req 20.11).
 *
 * Чистый модуль без runtime-зависимостей: валидирует диапазон дат
 * (≤365 дней, начало ≤ конец, валидные ISO-даты) и фильтр результата
 * операции из перечисления `SUCCESS | FAILURE` (плюс `ALL` для «без
 * фильтра»). Маппит результат на статусы `BackupSnapshotMeta`:
 *   - SUCCESS → CREATED, VERIFIED (бэкап создан / восстановление прошло);
 *   - FAILURE → FAILED (ошибка создания или несовпадение SHA-256).
 *
 * Используется server-страницей и тестами. Локализация ошибок ru/kk/en
 * с fallback на ru (Req 12.13).
 */

import { type Locale } from "@hotel-pms/shared";

/** Максимум календарных дней в диапазоне журнала (Req 20.11). */
export const BACKUP_RANGE_MAX_DAYS = 365;

/** Диапазон по умолчанию, если фильтр не задан (последние 30 дней). */
export const BACKUP_DEFAULT_RANGE_DAYS = 30;

/** Статусы Backup_Snapshot (совпадают с enum BackupStatus в schema). */
export const BACKUP_STATUSES = ["CREATED", "VERIFIED", "FAILED"] as const;
export type BackupStatus = (typeof BACKUP_STATUSES)[number];

/** Фильтр результата операции (Req 20.11). */
export const BACKUP_RESULTS = ["ALL", "SUCCESS", "FAILURE"] as const;
export type BackupResult = (typeof BACKUP_RESULTS)[number];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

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

/** Нормализует строку результата к `BackupResult` (по умолчанию ALL). */
export function parseResult(value: string | null | undefined): BackupResult {
  if (value === "SUCCESS" || value === "FAILURE") {
    return value;
  }
  return "ALL";
}

/** Статусы, соответствующие фильтру результата (пусто = без ограничения). */
export function statusesForResult(result: BackupResult): BackupStatus[] {
  switch (result) {
    case "SUCCESS":
      return ["CREATED", "VERIFIED"];
    case "FAILURE":
      return ["FAILED"];
    case "ALL":
    default:
      return [];
  }
}

/** Закрытый набор i18n-ключей ошибок фильтра. */
export type BackupErrorKey =
  | "errors.backups.dateInvalid"
  | "errors.backups.rangeInvalid"
  | "errors.backups.rangeTooLong";

export const BACKUP_FALLBACK_LOCALE: Locale = "ru";

/** Успешный результат валидации фильтра. */
export interface BackupFilter {
  readonly fromIso: string;
  readonly toIso: string;
  readonly result: BackupResult;
  /** Статусы для where-клаузы (пусто = все). */
  readonly statuses: readonly BackupStatus[];
}

export type BackupFilterValidation =
  | { readonly ok: true; readonly filter: BackupFilter }
  | { readonly ok: false; readonly error: BackupErrorKey };

/**
 * Диапазон по умолчанию: `[today - 30d, today]` в UTC. `todayIso` —
 * injected (для детерминизма тестов и TZ-независимости вызывающего).
 */
export function defaultRange(todayIso: string): {
  fromIso: string;
  toIso: string;
} {
  const today = isoDateToUtc(todayIso);
  const from = new Date(
    today.getTime() - BACKUP_DEFAULT_RANGE_DAYS * MS_PER_DAY,
  );
  return { fromIso: from.toISOString().slice(0, 10), toIso: todayIso };
}

/**
 * Валидирует фильтр журнала бэкапов (Req 20.11). Если `fromIso`/`toIso`
 * не заданы (null/undefined/пусто) — подставляет диапазон по умолчанию
 * вокруг `todayIso`. Проверяет: валидность дат, начало ≤ конец, длину
 * ≤365 дней (включительно).
 */
export function validateBackupFilter(args: {
  readonly fromIso?: string | null;
  readonly toIso?: string | null;
  readonly result?: string | null;
  readonly todayIso: string;
}): BackupFilterValidation {
  const result = parseResult(args.result);

  const hasFrom = typeof args.fromIso === "string" && args.fromIso.length > 0;
  const hasTo = typeof args.toIso === "string" && args.toIso.length > 0;

  let fromIso: string;
  let toIso: string;
  if (!hasFrom && !hasTo) {
    const range = defaultRange(args.todayIso);
    fromIso = range.fromIso;
    toIso = range.toIso;
  } else {
    fromIso = hasFrom ? (args.fromIso as string) : args.todayIso;
    toIso = hasTo ? (args.toIso as string) : args.todayIso;
  }

  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) {
    return { ok: false, error: "errors.backups.dateInvalid" };
  }
  const delta = daysBetweenIso(fromIso, toIso);
  if (delta < 0) {
    return { ok: false, error: "errors.backups.rangeInvalid" };
  }
  // Включительно: число дней = delta + 1; лимит 365.
  if (delta + 1 > BACKUP_RANGE_MAX_DAYS) {
    return { ok: false, error: "errors.backups.rangeTooLong" };
  }

  return {
    ok: true,
    filter: { fromIso, toIso, result, statuses: statusesForResult(result) },
  };
}

const MESSAGES: Readonly<
  Record<BackupErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.backups.dateInvalid": {
    ru: "Укажите корректные даты в формате ГГГГ-ММ-ДД.",
    kk: "Күндерді ЖЖЖЖ-АА-КК пішімінде дұрыс көрсетіңіз.",
    en: "Provide valid dates in YYYY-MM-DD format.",
  },
  "errors.backups.rangeInvalid": {
    ru: "Дата начала не может быть позже даты окончания.",
    kk: "Басталу күні аяқталу күнінен кеш болмауы керек.",
    en: "The start date cannot be later than the end date.",
  },
  "errors.backups.rangeTooLong": {
    ru: `Диапазон журнала не может превышать ${BACKUP_RANGE_MAX_DAYS} календарных дней.`,
    kk: `Журнал диапазоны ${BACKUP_RANGE_MAX_DAYS} күнтізбелік күннен аспауы керек.`,
    en: `The log range cannot exceed ${BACKUP_RANGE_MAX_DAYS} calendar days.`,
  },
};

export function localizeBackupError(
  key: BackupErrorKey,
  locale: Locale = BACKUP_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.backups.dateInvalid"][BACKUP_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[BACKUP_FALLBACK_LOCALE];
}

/** Локализованная подпись статуса бэкапа (Req 12.13). */
const STATUS_LABELS: Readonly<
  Record<BackupStatus, Readonly<Record<Locale, string>>>
> = {
  CREATED: {
    ru: "Создан",
    kk: "Жасалды",
    en: "Created",
  },
  VERIFIED: {
    ru: "Проверен",
    kk: "Тексерілді",
    en: "Verified",
  },
  FAILED: {
    ru: "Ошибка",
    kk: "Қате",
    en: "Failed",
  },
};

export function backupStatusLabel(
  status: BackupStatus,
  locale: Locale = BACKUP_FALLBACK_LOCALE,
): string {
  const entry = STATUS_LABELS[status];
  if (!entry) {
    return status;
  }
  return entry[locale] ?? entry[BACKUP_FALLBACK_LOCALE];
}

/** Форматирует размер в байтах в human-readable строку (КБ/МБ/ГБ). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "—";
  }
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  const units = ["КБ", "МБ", "ГБ", "ТБ"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}
