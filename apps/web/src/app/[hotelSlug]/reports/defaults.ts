import { todayIsoInTimezone } from "@hotel-pms/shared";

/**
 * Hotel PMS — дефолтные диапазоны дат для отчётов (task 11.1–11.5).
 *
 * По умолчанию отчёт строится за последние 30 дней по дату «сегодня» в
 * часовом поясе тенанта (Req 15.4). Чистые функции для переиспользования
 * в RSC-страницах.
 */

const MS_PER_DAY = 86_400_000;

/** `{ from, to }` ISO-даты: последние `days` дней, включая сегодня (TZ тенанта). */
export function defaultRange(
  tenantTimezone: string,
  days = 30,
): { from: string; to: string } {
  const todayIso = todayIsoInTimezone(tenantTimezone);
  const [y, m, d] = todayIso.split("-").map(Number);
  const todayUtc = Date.UTC(y, m - 1, d);
  const fromUtc = todayUtc - (days - 1) * MS_PER_DAY;
  return {
    from: new Date(fromUtc).toISOString().slice(0, 10),
    to: todayIso,
  };
}

/** Сегодня в TZ тенанта (для отчётов по одной дате). */
export function todayIso(tenantTimezone: string): string {
  return todayIsoInTimezone(tenantTimezone);
}
