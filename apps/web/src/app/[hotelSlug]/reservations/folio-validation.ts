/**
 * Hotel PMS — validation, error keys, i18n для Folio-операций
 * (tasks 6.6–6.11): ad-hoc charge, payment, reversal payment/charge.
 *
 * Чистый модуль БЕЗ Prisma/Next.js: zod-схемы + локализация (fallback
 * на ru, Req 12.13). Денежные суммы валидируются через
 * `positiveKztSchema` из shared (0.01..999 999 999.99, 2 знака) —
 * единый источник правды формата KZT.
 *
 * Покрываемые требования:
 *   - Req 9.15, 9.16 — ad-hoc charge: title 1..100, category enum,
 *                      amount 0.01..999 999 999.99, note 0..500.
 *   - Req 9.3, 9.4   — payment: amount positiveKzt, method enum.
 *   - Req 9.8, 9.9   — kaspiReference 0..64 (только для KASPI).
 *   - Req 9.7, 9.18, 9.19 — reverse payment: amount 0.01..original,
 *                      reason 1..500.
 *   - Req 9.20, 9.21, 9.22 — reverse charge: те же ограничения.
 */

import {
  chargeCategorySchema,
  paymentMethodSchema,
  positiveKztSchema,
  type Locale,
} from "@hotel-pms/shared";
import { z } from "zod";

// =========================================================================
// Constraints
// =========================================================================

export const CHARGE_TITLE_MIN = 1;
export const CHARGE_TITLE_MAX = 100;
export const CHARGE_NOTE_MAX = 500;
export const KASPI_REFERENCE_MAX = 64;
export const REVERSE_REASON_MIN = 1;
export const REVERSE_REASON_MAX = 500;

/** Запрет управляющих символов (как в Guest/RatePlan). */
const NO_CONTROL_CHARS_REGEX = /^[^\u0000-\u001F\u007F]+$/u;

// =========================================================================
// Primitive schemas
// =========================================================================

/** Название ad-hoc начисления — 1..100 символов, без control chars. */
export const chargeTitleSchema = z
  .string()
  .trim()
  .min(CHARGE_TITLE_MIN)
  .max(CHARGE_TITLE_MAX)
  .regex(NO_CONTROL_CHARS_REGEX);

/** Опциональное примечание 0..500 (пустое → undefined). */
export const chargeNoteSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v !== "string") {
      return undefined;
    }
    const trimmed = v.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .pipe(z.string().max(CHARGE_NOTE_MAX).optional());

/**
 * kaspiReference: 0..64 символа (Req 9.8). Пустую строку сохраняем как
 * `undefined` (референс не задан). Длиннее 64 → ошибка (Req 9.9).
 */
export const kaspiReferenceSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v !== "string") {
      return undefined;
    }
    const trimmed = v.trim();
    return trimmed.length === 0 ? undefined : trimmed;
  })
  .pipe(z.string().max(KASPI_REFERENCE_MAX).optional());

/** Причина сторно 1..500 (Req 9.7, 9.19, 9.22). */
export const reverseReasonSchema = z
  .string()
  .trim()
  .min(REVERSE_REASON_MIN)
  .max(REVERSE_REASON_MAX);

// =========================================================================
// Composite schemas
// =========================================================================

/** Ad-hoc charge (Req 9.15). */
export const addChargeSchema = z.object({
  folioId: z.string().uuid(),
  title: chargeTitleSchema,
  category: chargeCategorySchema,
  amount: positiveKztSchema,
  note: chargeNoteSchema,
});
export type AddChargeInput = z.infer<typeof addChargeSchema>;

/** Регистрация оплаты (Req 9.3, 9.8). */
export const registerPaymentSchema = z.object({
  folioId: z.string().uuid(),
  method: paymentMethodSchema,
  amount: positiveKztSchema,
  kaspiReference: kaspiReferenceSchema,
});
export type RegisterPaymentInput = z.infer<typeof registerPaymentSchema>;

/** Сторно оплаты/начисления (Req 9.7, 9.20). Верхняя граница суммы
 * (≤ исходной) проверяется в Server Action, т.к. требует БД. */
export const reverseSchema = z.object({
  id: z.string().uuid(),
  amount: positiveKztSchema,
  reason: reverseReasonSchema,
});
export type ReverseInput = z.infer<typeof reverseSchema>;

// =========================================================================
// Error keys + i18n
// =========================================================================

export type FolioField =
  | "title"
  | "category"
  | "amount"
  | "note"
  | "method"
  | "kaspiReference"
  | "reason";

export type FolioErrorKey =
  | "errors.folioOp.titleInvalid"
  | "errors.folioOp.categoryInvalid"
  | "errors.folioOp.amountInvalid"
  | "errors.folioOp.noteInvalid"
  | "errors.folioOp.methodInvalid"
  | "errors.folioOp.kaspiReferenceInvalid"
  | "errors.folioOp.reasonInvalid"
  | "errors.folioOp.folioNotFound"
  | "errors.folioOp.folioNotWritable"
  | "errors.folioOp.paymentExceedsCharges"
  | "errors.folioOp.reverseExceedsOriginal"
  | "errors.folioOp.alreadyReversed"
  | "errors.folioOp.notFound"
  | "errors.folioOp.forbidden"
  | "errors.folioOp.unknown";

export type FolioFieldErrors = Partial<Record<FolioField, FolioErrorKey>>;

export const FOLIO_FALLBACK_LOCALE: Locale = "ru";

const FOLIO_MESSAGES: Readonly<
  Record<FolioErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.folioOp.titleInvalid": {
    ru: `Введите название начисления от ${CHARGE_TITLE_MIN} до ${CHARGE_TITLE_MAX} символов.`,
    kk: `Есептеу атауын ${CHARGE_TITLE_MIN}–${CHARGE_TITLE_MAX} таңба аралығында енгізіңіз.`,
    en: `Enter a charge title between ${CHARGE_TITLE_MIN} and ${CHARGE_TITLE_MAX} characters.`,
  },
  "errors.folioOp.categoryInvalid": {
    ru: "Выберите категорию начисления.",
    kk: "Есептеу санатын таңдаңыз.",
    en: "Choose a charge category.",
  },
  "errors.folioOp.amountInvalid": {
    ru: "Сумма должна быть от 0.01 до 999 999 999.99 ₸ с не более чем двумя знаками после запятой.",
    kk: "Сома 0.01-ден 999 999 999.99 ₸-ге дейін, ондық белгілерден аспауы керек.",
    en: "Amount must be between 0.01 and 999 999 999.99 ₸ with at most two decimals.",
  },
  "errors.folioOp.noteInvalid": {
    ru: `Примечание не должно превышать ${CHARGE_NOTE_MAX} символов.`,
    kk: `Ескертпе ${CHARGE_NOTE_MAX} таңбадан аспауы керек.`,
    en: `The note must not exceed ${CHARGE_NOTE_MAX} characters.`,
  },
  "errors.folioOp.methodInvalid": {
    ru: "Выберите метод оплаты.",
    kk: "Төлем әдісін таңдаңыз.",
    en: "Choose a payment method.",
  },
  "errors.folioOp.kaspiReferenceInvalid": {
    ru: `Референс Kaspi не должен превышать ${KASPI_REFERENCE_MAX} символов.`,
    kk: `Kaspi сілтемесі ${KASPI_REFERENCE_MAX} таңбадан аспауы керек.`,
    en: `The Kaspi reference must not exceed ${KASPI_REFERENCE_MAX} characters.`,
  },
  "errors.folioOp.reasonInvalid": {
    ru: `Укажите причину сторнирования от ${REVERSE_REASON_MIN} до ${REVERSE_REASON_MAX} символов.`,
    kk: `Сторнолау себебін ${REVERSE_REASON_MIN}–${REVERSE_REASON_MAX} таңба аралығында көрсетіңіз.`,
    en: `Provide a reversal reason between ${REVERSE_REASON_MIN} and ${REVERSE_REASON_MAX} characters.`,
  },
  "errors.folioOp.folioNotFound": {
    ru: "Счёт не найден.",
    kk: "Шот табылмады.",
    en: "Folio not found.",
  },
  "errors.folioOp.folioNotWritable": {
    ru: "Счёт закрыт — новые операции недоступны. Переоткройте счёт, чтобы продолжить.",
    kk: "Шот жабылған — жаңа операциялар қолжетімсіз. Жалғастыру үшін шотты қайта ашыңыз.",
    en: "The folio is closed — new operations are not allowed. Reopen it to continue.",
  },
  "errors.folioOp.paymentExceedsCharges": {
    ru: "Сумма оплаты превышает непогашенный остаток. Максимально допустимая сумма указана в форме.",
    kk: "Төлем сомасы өтелмеген қалдықтан асып тұр. Рұқсат етілген ең көп сома формада көрсетілген.",
    en: "The payment exceeds the outstanding balance. The maximum allowed amount is shown in the form.",
  },
  "errors.folioOp.reverseExceedsOriginal": {
    ru: "Сумма сторнирования превышает доступную для сторно сумму исходной операции.",
    kk: "Сторнолау сомасы бастапқы операцияның қолжетімді сомасынан асып тұр.",
    en: "The reversal exceeds the amount available to reverse on the original operation.",
  },
  "errors.folioOp.alreadyReversed": {
    ru: "Эта операция уже сторнирована.",
    kk: "Бұл операция бұрын сторноланған.",
    en: "This operation has already been reversed.",
  },
  "errors.folioOp.notFound": {
    ru: "Операция не найдена.",
    kk: "Операция табылмады.",
    en: "Operation not found.",
  },
  "errors.folioOp.forbidden": {
    ru: "Недостаточно прав для выполнения операции.",
    kk: "Әрекетті орындауға құқығыңыз жеткіліксіз.",
    en: "You do not have permission to perform this action.",
  },
  "errors.folioOp.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/** Локализует ключ ошибки Folio-операции (fallback на ru, Req 12.13). */
export function localizeFolioError(
  key: FolioErrorKey,
  locale: Locale = FOLIO_FALLBACK_LOCALE,
): string {
  const entry = FOLIO_MESSAGES[key];
  if (!entry) {
    return FOLIO_MESSAGES["errors.folioOp.unknown"][FOLIO_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[FOLIO_FALLBACK_LOCALE];
}

function pathToFieldAndKey(
  path: ReadonlyArray<string | number>,
): { field: FolioField; key: FolioErrorKey } | null {
  switch (path[0]) {
    case "title":
      return { field: "title", key: "errors.folioOp.titleInvalid" };
    case "category":
      return { field: "category", key: "errors.folioOp.categoryInvalid" };
    case "amount":
      return { field: "amount", key: "errors.folioOp.amountInvalid" };
    case "note":
      return { field: "note", key: "errors.folioOp.noteInvalid" };
    case "method":
      return { field: "method", key: "errors.folioOp.methodInvalid" };
    case "kaspiReference":
      return {
        field: "kaspiReference",
        key: "errors.folioOp.kaspiReferenceInvalid",
      };
    case "reason":
      return { field: "reason", key: "errors.folioOp.reasonInvalid" };
    default:
      return null;
  }
}

/** Преобразует `ZodError` в `FolioFieldErrors` (первый wins на поле). */
export function fieldErrorsFromZod(error: z.ZodError): FolioFieldErrors {
  const errors: FolioFieldErrors = {};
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
