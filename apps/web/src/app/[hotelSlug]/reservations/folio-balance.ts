import { addKzt, subKzt, type Decimal } from "@hotel-pms/shared";

/**
 * Hotel PMS — расчёт непогашенного остатка Folio (task 5.2, Req 9.5).
 *
 * Чистая функция: outstanding = Σ(charges) − Σ(payments). Сторно
 * (reversals) уже представлены отдельными строками с отрицательными
 * суммами (Charge/Payment.amount может быть отрицательным — см.
 * schema.prisma), поэтому отдельной обработки сторно здесь не нужно:
 * достаточно просуммировать все amount как есть.
 *
 * Все вычисления — через KZT-хелперы (`addKzt`/`subKzt`) с банковским
 * округлением до двух знаков (Req 9.2, 9.5). Принимаем суммы как
 * `Decimal.Value` (Prisma.Decimal | string | number) — вызывающий
 * передаёт `charge.amount`/`payment.amount` напрямую.
 *
 * Полноценный VIEW/функция `folioBalance(folioId)` на стороне БД —
 * task 6.12; здесь — переиспользуемая чистая логика для check-out и
 * для будущих folio-операций, покрытая unit-тестами.
 */

export function sumCharges(amounts: readonly Decimal.Value[]): Decimal {
  return addKzt(0, ...amounts);
}

export function sumPayments(amounts: readonly Decimal.Value[]): Decimal {
  return addKzt(0, ...amounts);
}

/**
 * Непогашенный остаток = сумма начислений − сумма оплат, округлённый
 * банковским правилом до двух знаков. Может быть отрицательным
 * (переплата) — вызывающий решает, как трактовать.
 */
export function outstandingBalance(
  chargeAmounts: readonly Decimal.Value[],
  paymentAmounts: readonly Decimal.Value[],
): Decimal {
  return subKzt(sumCharges(chargeAmounts), sumPayments(paymentAmounts));
}

/** true, если непогашенный остаток ровно `0.00` (Req 6.4, 9.5). */
export function isSettled(
  chargeAmounts: readonly Decimal.Value[],
  paymentAmounts: readonly Decimal.Value[],
): boolean {
  return outstandingBalance(chargeAmounts, paymentAmounts).isZero();
}
