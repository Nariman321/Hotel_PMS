/**
 * Hotel PMS — операции с PII гостя для переиспользования web + workers
 * (tasks 15.1, 15.2, 14.3; Req 21.2, 21.3, 21.5, 21.8).
 *
 * Функции принимают транзакционный клиент `tx` (обычно из
 * `withTenant(...)`, RLS) — анонимизация и экспорт идут в одной транзакции
 * с записью аудита на стороне вызывающего. Плейсхолдеры берутся из
 * `@hotel-pms/shared` (единый формат, Req 21.3).
 */

import type { Prisma } from "@prisma/client";

/**
 * Детерминированные плейсхолдеры анонимизации (Req 21.3). Дублируют
 * формат из `@hotel-pms/shared` (`anonymizedGuestValues`), но объявлены
 * здесь, чтобы `packages/db` не зависел от `packages/shared`. Формат
 * обязан совпадать; покрыто тестом в web (`pii-anonymize`).
 */
const ANONYMIZED_DOB_ISO = "1900-01-01";
const ANONYMIZED_DOCUMENT = "АНОНИМ";

/** Экспортируемый снимок PII гостя (Req 21.2). */
export interface GuestPiiExport {
  readonly guest: {
    readonly id: string;
    readonly lastName: string;
    readonly firstName: string;
    readonly middleName: string | null;
    readonly dateOfBirth: string | null;
    readonly documentType: string | null;
    readonly documentNumber: string | null;
    readonly citizenship: string | null;
    readonly phone: string | null;
    readonly email: string | null;
    readonly isAnonymized: boolean;
  };
  readonly reservations: ReadonlyArray<{
    readonly id: string;
    readonly checkInDate: string;
    readonly checkOutDate: string;
  }>;
}

/**
 * Экспорт всех атрибутов Guest + связанных Reservation (id, даты) —
 * Req 21.2. `null`, если Guest не найден в тенанте.
 */
export async function exportGuestPiiInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  guestId: string,
): Promise<GuestPiiExport | null> {
  const guest = await tx.guest.findFirst({
    where: { id: guestId, tenantId },
    select: {
      id: true,
      lastName: true,
      firstName: true,
      middleName: true,
      dateOfBirth: true,
      documentType: true,
      documentNumber: true,
      citizenship: true,
      phone: true,
      email: true,
      isAnonymized: true,
    },
  });
  if (!guest) {
    return null;
  }

  const reservations = await tx.reservation.findMany({
    where: { tenantId, guestId },
    orderBy: { checkInDate: "asc" },
    select: { id: true, checkInDate: true, checkOutDate: true },
  });

  return {
    guest: {
      id: guest.id,
      lastName: guest.lastName,
      firstName: guest.firstName,
      middleName: guest.middleName,
      dateOfBirth: guest.dateOfBirth
        ? guest.dateOfBirth.toISOString().slice(0, 10)
        : null,
      documentType: guest.documentType,
      documentNumber: guest.documentNumber,
      citizenship: guest.citizenship,
      phone: guest.phone,
      email: guest.email,
      isAnonymized: guest.isAnonymized,
    },
    reservations: reservations.map((r) => ({
      id: r.id,
      checkInDate: r.checkInDate.toISOString().slice(0, 10),
      checkOutDate: r.checkOutDate.toISOString().slice(0, 10),
    })),
  };
}

/** Результат анонимизации. */
export type AnonymizeGuestResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "not_found" | "already_anonymized" };

/**
 * Анонимизирует Guest на месте (Req 21.3, 21.8): заменяет PII на
 * детерминированные плейсхолдеры, обнуляет email/phone, ставит
 * `isAnonymized=true` + `anonymizedAt`. Ссылки Reservation НЕ трогаются
 * (Req 21.8). Идемпотентно: повторный вызов для уже анонимизированного
 * возвращает `already_anonymized` без изменений.
 */
export async function anonymizeGuestInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  guestId: string,
): Promise<AnonymizeGuestResult> {
  const guest = await tx.guest.findFirst({
    where: { id: guestId, tenantId },
    select: { id: true, isAnonymized: true },
  });
  if (!guest) {
    return { ok: false, reason: "not_found" };
  }
  if (guest.isAnonymized) {
    return { ok: false, reason: "already_anonymized" };
  }

  const placeholder = `АНОНИМ-${guestId}`;
  await tx.guest.update({
    where: { id: guestId },
    data: {
      lastName: placeholder,
      firstName: placeholder,
      middleName: "",
      citizenship: "",
      dateOfBirth: new Date(`${ANONYMIZED_DOB_ISO}T00:00:00.000Z`),
      documentType: ANONYMIZED_DOCUMENT,
      documentNumber: ANONYMIZED_DOCUMENT,
      email: null,
      phone: null,
      isAnonymized: true,
      anonymizedAt: new Date(),
    },
  });
  return { ok: true };
}
