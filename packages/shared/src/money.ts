/**
 * Hotel PMS — money utilities (KZT, тенге).
 *
 * Все денежные суммы в системе хранятся и считаются в тенге через
 * `decimal.js` с двумя знаками после запятой и банковским округлением
 * (HALF_EVEN). База данных использует Decimal(15,2) (Requirements 8.1,
 * 8.4, 9.2, 9.5).
 *
 * Форматирование строго фиксировано Requirement 8.9:
 * `{сумма} ₸` с разделителем тысяч в виде неразрывного пробела (U+00A0)
 * и неразрывным пробелом перед символом тенге.
 *
 * Это осознанный выбор: мы не используем `Intl.NumberFormat('ru-KZ', {
 * style: 'currency', currency: 'KZT' })`, потому что разные ICU-версии
 * браузеров и Node форматируют KZT по-разному (то `KZT 12 500`, то
 * `12 500 ₸`, то `12 500,00 ₸`), а Req 8.9 требует ровно один формат.
 */

import { Decimal } from "decimal.js";

/** Неразрывный пробел U+00A0 — Req 8.9. */
const NBSP = "\u00A0";

/** Символ тенге. */
const TENGE_SIGN = "₸";

/** Минимальная положительная сумма (Req 8.1, 9.3): `0.01 KZT`. */
export const KZT_MIN_POSITIVE: Decimal = new Decimal("0.01");

/** Максимальная сумма (Req 8.1, 9.3, 11.4): `999 999 999.99 KZT`. */
export const KZT_MAX: Decimal = new Decimal("999999999.99");

/** Ноль тенге как канонический Decimal с двумя знаками. */
export const KZT_ZERO: Decimal = new Decimal("0").toDecimalPlaces(
  2,
  Decimal.ROUND_HALF_EVEN,
);

/**
 * Привести произвольный `Decimal.Value` к канонической форме KZT —
 * Decimal с двумя знаками и банковским округлением.
 *
 * Используется как нормализатор на входе и выходе всех денежных
 * операций. Это отвечает Req 9.2: "суммарные значения округлять до
 * двух десятичных знаков по правилу банковского округления".
 */
export function toKzt(value: Decimal.Value): Decimal {
  return new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);
}

/**
 * Сложение нескольких сумм. Возвращает Decimal с двумя знаками.
 *
 * Сложение в Decimal не даёт промежуточного round-off, банковское
 * округление применяется один раз в самом конце.
 */
export function addKzt(...values: Decimal.Value[]): Decimal {
  const sum = values.reduce<Decimal>(
    (acc, v) => acc.plus(new Decimal(v)),
    new Decimal(0),
  );
  return toKzt(sum);
}

/**
 * Разность `a - b`, округлённая до двух знаков банковским округлением.
 * Может быть отрицательной — это допустимо для сторно (Req 9.7, 9.20).
 */
export function subKzt(a: Decimal.Value, b: Decimal.Value): Decimal {
  return toKzt(new Decimal(a).minus(new Decimal(b)));
}

/**
 * Умножение суммы `a` на число `n` (например, цена × число Stay_Date).
 * Округление до двух знаков HALF_EVEN.
 */
export function mulKzt(a: Decimal.Value, n: Decimal.Value): Decimal {
  return toKzt(new Decimal(a).times(new Decimal(n)));
}

/**
 * Сравнение двух сумм в KZT. Возвращает классические `-1 | 0 | 1`,
 * чтобы можно было использовать как компаратор в `Array.prototype.sort`.
 */
export function compareKzt(a: Decimal.Value, b: Decimal.Value): -1 | 0 | 1 {
  const cmp = new Decimal(a).comparedTo(new Decimal(b));
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

/**
 * Форматирование суммы в строку вида `12 500 ₸` (Req 8.9, 12.9).
 *
 * - Разделитель тысяч — неразрывный пробел U+00A0.
 * - Между числом и `₸` тоже неразрывный пробел.
 * - Если в сумме есть копейки (нецелый Decimal), показываем два знака
 *   через точку: `12 500.50 ₸`. Точка выбрана осознанно как
 *   ASCII-разделитель, не зависящий от локали отображения; Req 8.9
 *   фиксирует только разделитель тысяч и символ валюты.
 *
 * Сумма заранее приводится к Decimal(2) банковским округлением, чтобы
 * `formatKzt` была идемпотентной для одинаковых входных значений.
 */
export function formatKzt(value: Decimal.Value): string {
  const normalized = toKzt(value);
  const negative = normalized.isNegative();
  const abs = normalized.abs();

  // Разделение целой и дробной части без зависимости от локального формата.
  const fixed = abs.toFixed(2);
  const [whole, fraction] = fixed.split(".") as [string, string];

  // Группировка по 3 разряда с U+00A0.
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

  const numberPart =
    fraction === "00" ? groupedWhole : `${groupedWhole}.${fraction}`;
  const signed = negative ? `-${numberPart}` : numberPart;

  return `${signed}${NBSP}${TENGE_SIGN}`;
}

/**
 * Парсинг строки, ранее произведённой `formatKzt`, обратно в Decimal.
 *
 * Принимает:
 *   - U+00A0 и обычные пробелы как разделители тысяч;
 *   - точку как разделитель дробной части (то, что пишет formatKzt);
 *   - запятую как разделитель дробной части (на случай ввода вручную
 *     по русской локали);
 *   - суффикс ` ₸` или ` тенге` (с любым типом пробела) или его
 *     отсутствие.
 *
 * Не принимает:
 *   - больше двух знаков после запятой;
 *   - значения вне диапазона `[-KZT_MAX, KZT_MAX]`;
 *   - буквы и иные символы помимо разрешённых выше.
 *
 * Round-trip property: для любого `x` с не более чем 2 знаками после
 * запятой и `|x| ≤ KZT_MAX` выполнено `parseKzt(formatKzt(x)).eq(x)`.
 * Эта property проверяется в фазе 18 (P12).
 */
export function parseKzt(input: string): Decimal {
  if (typeof input !== "string") {
    throw new Error("parseKzt: input must be a string");
  }

  // Снимаем валютный суффикс (₸ или " тенге") и крайние пробелы.
  let cleaned = input.trim();
  cleaned = cleaned.replace(/[\u00A0\s]*(?:₸|тенге)\s*$/iu, "").trim();

  if (cleaned.length === 0) {
    throw new Error(`parseKzt: cannot parse empty amount from "${input}"`);
  }

  // Убираем все пробелы (обычные и U+00A0) — это разделители тысяч.
  cleaned = cleaned.replace(/[\u00A0\s]/g, "");

  // Унифицируем десятичный разделитель: запятую превращаем в точку.
  cleaned = cleaned.replace(",", ".");

  // Финальная проверка формата: опциональный минус, цифры, опциональная
  // дробная часть до двух знаков.
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`parseKzt: invalid amount format "${input}"`);
  }

  const result = toKzt(cleaned);

  if (result.abs().greaterThan(KZT_MAX)) {
    throw new Error(
      `parseKzt: amount "${input}" is out of allowed range [-${KZT_MAX.toFixed(
        2,
      )}, ${KZT_MAX.toFixed(2)}]`,
    );
  }

  return result;
}

/** Re-export `Decimal` для удобства потребителей пакета. */
export { Decimal };
