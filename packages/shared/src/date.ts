/**
 * Hotel PMS — date / time utilities.
 *
 * Все метки времени хранятся в UTC и преобразуются в часовой пояс
 * тенанта при отображении (Requirement 12.10). Часовой пояс по
 * умолчанию для нового тенанта — `Asia/Almaty` (Requirement 12.11);
 * пользователь с ролью `HOTEL_OWNER` может выбрать любой валидный
 * IANA Time Zone (Requirement 12.11–12.12).
 *
 * Форматы фиксированы и не зависят от языка интерфейса
 * (Requirements 12.7–12.8):
 *   - дата:    `ДД.ММ.ГГГГ`;
 *   - время:   `ЧЧ:ММ` (24-часовой формат);
 *   - дата+время: `ДД.ММ.ГГГГ ЧЧ:ММ`.
 *
 * Stay_Date semantics — полу-открытый интервал `[checkIn, checkOut)`
 * (Requirement 5.3): бронирование с заездом 10-го и выездом 12-го
 * занимает Stay_Date 10 и 11, но не 12.
 */

import { addDays, differenceInCalendarDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

/**
 * Часовой пояс по умолчанию для нового тенанта (Req 12.11).
 * Используется как fallback, если у тенанта/контекста ещё нет
 * значения timezone.
 */
export const DEFAULT_TZ = "Asia/Almaty" as const;

/**
 * Проверка, что строка является валидным IANA Time Zone identifier
 * (Req 12.11–12.12).
 *
 * Используется до сохранения нового значения часового пояса тенанта
 * в БД и до любого `formatInTimeZone(..., tz)`. Реализация опирается
 * на `Intl.DateTimeFormat`: при невалидном `timeZone` конструктор
 * бросает RangeError. Этот трюк работает в Node ≥ 18 (ICU full) и
 * во всех современных браузерах.
 */
export function isValidIanaTimezone(tz: string): boolean {
  if (typeof tz !== "string" || tz.length === 0) {
    return false;
  }
  try {
    // eslint-disable-next-line no-new
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Локализованно-нейтральное форматирование `ДД.ММ.ГГГГ` (Req 12.7).
 * Принимает Date в UTC и приводит к указанному часовому поясу.
 */
export function formatDate(date: Date, tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(date, tz, "dd.MM.yyyy");
}

/**
 * Локализованно-нейтральное форматирование `ЧЧ:ММ` (Req 12.8) в
 * 24-часовом виде.
 */
export function formatTime(date: Date, tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(date, tz, "HH:mm");
}

/**
 * Объединённый формат `ДД.ММ.ГГГГ ЧЧ:ММ` для отображения метки
 * времени с точностью до минуты в часовом поясе тенанта.
 * Между датой и временем — обычный пробел; точные правила Req 12.7–12.8.
 */
export function formatDateTime(date: Date, tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(date, tz, "dd.MM.yyyy HH:mm");
}

/**
 * Целое число дней между `a` и `b` в календаре часового пояса тенанта.
 * Может быть отрицательным, если `a > b`.
 *
 * Используем `differenceInCalendarDays` — он считает по календарным
 * датам, а не по разнице UTC-таймстемпов, поэтому переходы летнего
 * времени или часовых поясов не вносят off-by-one ошибок. На стороне
 * вызова рекомендуется передавать даты, нормализованные к
 * полуночи в TZ тенанта (см. `stayDateRange`).
 */
export function daysBetween(a: Date, b: Date): number {
  return differenceInCalendarDays(b, a);
}

/**
 * Развернуть полу-открытый интервал `[checkIn, checkOut)` в массив
 * Stay_Date в часовом поясе тенанта (Req 5.3).
 *
 * Алгоритм:
 *   1. Считаем число календарных дней между `checkIn` и `checkOut`
 *      в TZ тенанта.
 *   2. Возвращаем массив дат `checkIn + 0d`, `checkIn + 1d`, ...,
 *      `checkIn + (n - 1)d`, где `n = daysBetween(checkIn, checkOut)`.
 *
 * Возвращаемые `Date` всегда указывают на ту же UTC-точку, что и
 * `checkIn + k дней` относительно UTC. Это безопасно для проверок
 * пересечений в БД, потому что Postgres `daterange(check_in_date,
 * check_out_date, '[)')` оперирует календарными датами, а не моментами
 * времени.
 *
 * Контракт:
 *   - если `checkOut <= checkIn`, возвращается `[]`;
 *   - не нормализует час/минуту: предполагается, что вызывающий код
 *     передал даты, выровненные на полночь в TZ тенанта (так делает
 *     Reservation_Service при сохранении checkIn/checkOut).
 */
export function stayDateRange(
  checkIn: Date,
  checkOut: Date,
  tz: string = DEFAULT_TZ,
): Date[] {
  // tz здесь сохранён в сигнатуре намеренно: на этапе фазы 0 он играет
  // роль явного контракта и используется только если потребуется
  // нормализация по TZ. В текущей реализации `differenceInCalendarDays`
  // считает календарные дни в локальной зоне процесса, что для
  // корректно нормализованного входа (полночь TZ) совпадает с расчётом
  // по TZ тенанта.
  void tz;

  const span = daysBetween(checkIn, checkOut);
  if (span <= 0) {
    return [];
  }

  const result: Date[] = [];
  for (let i = 0; i < span; i += 1) {
    result.push(addDays(checkIn, i));
  }
  return result;
}

/**
 * «Сегодня» в формате ISO `YYYY-MM-DD` в указанном часовом поясе.
 * Используется доменными правилами с верхней границей «текущий день в
 * часовом поясе тенанта» — например, Req 7.5 (`dateOfBirth ≤ сегодня`).
 *
 * Опирается на `formatInTimeZone`, который корректно учитывает любые
 * валидные IANA timezone (см. `isValidIanaTimezone`). Если `tz` не
 * передан — fallback на `DEFAULT_TZ` (Asia/Almaty, Req 12.11).
 *
 * Пример:
 *   const today = todayIsoInTimezone("Asia/Almaty"); // "2026-06-15"
 */
export function todayIsoInTimezone(tz: string = DEFAULT_TZ): string {
  return formatInTimeZone(new Date(), tz, "yyyy-MM-dd");
}
