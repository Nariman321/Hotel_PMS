/**
 * Hotel PMS — детерминированные плейсхолдеры анонимизации Guest
 * (Req 21.3). Чистый модуль без зависимостей: вычисляет значения, на
 * которые заменяются PII-атрибуты Guest. Используется и Server Action
 * `anonymizeGuest` (web), и фоновым worker `pii-anonymize` (workers) —
 * единый источник правды для формата плейсхолдеров.
 *
 * Правила (Req 21.3):
 *   - фамилия и имя → `АНОНИМ-{guestId}`;
 *   - отчество и гражданство → пустая строка;
 *   - дата рождения → `1900-01-01`;
 *   - тип/серия/номер документа → `АНОНИМ`;
 *   - email → NULL;
 *   - phone → NULL.
 */

/** Значения-плейсхолдеры для анонимизированного Guest (Req 21.3). */
export interface AnonymizedGuestValues {
  readonly lastName: string;
  readonly firstName: string;
  readonly middleName: string;
  readonly citizenship: string;
  readonly dateOfBirthIso: string;
  readonly documentType: string;
  readonly documentNumber: string;
  readonly email: null;
  readonly phone: null;
  readonly isAnonymized: true;
}

/** Дата рождения анонимизированного Guest (Req 21.3). */
export const ANONYMIZED_DATE_OF_BIRTH = "1900-01-01";

/** Маркер документа анонимизированного Guest (Req 21.3). */
export const ANONYMIZED_DOCUMENT = "АНОНИМ";

/**
 * Строит детерминированные значения анонимизации для Guest по его id
 * (Req 21.3). Идемпотентно: для одного `guestId` всегда один результат.
 */
export function anonymizedGuestValues(guestId: string): AnonymizedGuestValues {
  const placeholder = `АНОНИМ-${guestId}`;
  return {
    lastName: placeholder,
    firstName: placeholder,
    middleName: "",
    citizenship: "",
    dateOfBirthIso: ANONYMIZED_DATE_OF_BIRTH,
    documentType: ANONYMIZED_DOCUMENT,
    documentNumber: ANONYMIZED_DOCUMENT,
    email: null,
    phone: null,
    isAnonymized: true,
  };
}
