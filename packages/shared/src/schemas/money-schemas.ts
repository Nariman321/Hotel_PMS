/**
 * Hotel PMS — zod-схемы для денежных сумм (KZT).
 *
 * Все суммы передаются по сети как строки в "канонической" форме
 * (`123.45`, без разделителей тысяч и без символа валюты), а на сервере
 * парсятся в `Decimal` через `toKzt`. Это покрывает Req 8.1 и Req 9.3:
 * диапазон `[0.01, 999 999 999.99]` с точностью до двух десятичных
 * знаков.
 *
 * Регулярное выражение на входе фиксирует:
 *   - до 9 цифр в целой части (≤ 999 999 999);
 *   - 0–2 цифры в дробной части;
 *   - явная точка как разделитель — никакой запятой, никакого NBSP.
 */

import { Decimal } from "decimal.js";
import { z } from "zod";

import { KZT_MAX, KZT_MIN_POSITIVE, toKzt } from "../money.js";

/**
 * Схема суммы в KZT в каноническом представлении (`123` или `123.45`).
 * Может быть нулём (Req 8.7: total = 0.00 при `needsManualPricing`),
 * не может быть отрицательной — для сторно есть отдельные правила.
 */
export const kztAmountSchema = z
  .string()
  .regex(
    /^\d{1,9}(?:\.\d{1,2})?$/,
    "KZT amount must match /^\\d{1,9}(?:\\.\\d{1,2})?$/ (up to 9 integer digits and 0–2 fractional digits).",
  )
  .transform((s) => toKzt(s))
  .refine((d) => d.lessThanOrEqualTo(KZT_MAX), {
    message: `KZT amount must not exceed ${KZT_MAX.toFixed(2)}.`,
  });
export type KztAmount = z.infer<typeof kztAmountSchema>;

/**
 * Положительная сумма в KZT для случаев, когда ноль недопустим
 * (Req 8.1, 9.3, 9.4): минимум `0.01`, максимум `999 999 999.99`.
 */
export const positiveKztSchema = kztAmountSchema.refine(
  (d) => d.greaterThanOrEqualTo(KZT_MIN_POSITIVE),
  {
    message: `KZT amount must be at least ${KZT_MIN_POSITIVE.toFixed(2)}.`,
  },
);
export type PositiveKzt = z.infer<typeof positiveKztSchema>;

/** Re-export `Decimal` для удобства потребителей пакета. */
export { Decimal };
