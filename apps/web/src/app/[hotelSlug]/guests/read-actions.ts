"use server";

import { withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

/**
 * Hotel PMS — read Server Action `getGuestForEditAction` (task 3.6).
 *
 * Загружает ПОЛНЫЙ редактируемый набор полей Guest для предзаполнения
 * формы редактирования. Это важно для корректности: список и поиск
 * (`searchGuestsAction`) намеренно не возвращают документ/гражданство
 * (минимизация PII), а `updateGuestAction` перезаписывает все
 * опциональные поля значением из формы. Без полной подгрузки правка
 * гостя «обнулила» бы документ/гражданство. Поэтому диалог
 * редактирования сначала тянет полную карточку через этот экшен.
 *
 * Авторизация и tenant-scope — как в остальных guest-экшенах:
 * `requireRole("HOTEL_OWNER","RECEPTIONIST")` ДО Prisma (Req 7.8),
 * запрос внутри `withTenant` (RLS, Req 7.3). Чтение — без AuditLog.
 */

/** Полный редактируемый набор полей Guest для формы (dateOfBirth — ISO). */
export interface GuestEditRecord {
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
}

export type GetGuestForEditState =
  | { readonly ok: true; readonly guest: GuestEditRecord }
  | { readonly ok: false };

export async function getGuestForEditAction(
  guestId: string,
): Promise<GetGuestForEditState> {
  const tenant = await resolveTenant();
  await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  if (typeof guestId !== "string" || guestId.length === 0) {
    return { ok: false };
  }

  try {
    const guest = await withTenant(tenant.id, async (tx) =>
      tx.guest.findFirst({
        where: { id: guestId, tenantId: tenant.id },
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
        },
      }),
    );

    if (!guest) {
      return { ok: false };
    }

    return {
      ok: true,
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
      },
    };
  } catch (err) {
    console.error("[guest:getForEdit] failed", err);
    return { ok: false };
  }
}
