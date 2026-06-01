"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { setSetupFlag } from "./setup-progress";
import {
  TENANT_CURRENCY,
  fieldErrorsFromZod,
  hotelProfileSchema,
  rawHotelProfileFromFormData,
  type HotelProfileErrorKey,
  type HotelProfileFieldErrors,
} from "./hotel-profile-validation";

/**
 * Hotel PMS — Server Action шага HOTEL_PROFILE Onboarding_Wizard
 * (task 9.2, Req 18.5, 18.6, 18.14, 18.18).
 *
 * Поведение:
 *   - RBAC: только HOTEL_OWNER своего тенанта (`requireRole`), отказ
 *     бросается ДО любого Prisma-запроса — состояние не меняется
 *     (Req 1.4, 2.11);
 *   - валидация входа `hotelProfileSchema`; при нарушении — отказ с
 *     локализуемыми ошибками полей, БЕЗ изменения данных и Setup_Progress
 *     (Req 18.6);
 *   - при успехе в ОДНОЙ транзакции: обновляются `Tenant.name/timezone/
 *     defaultLocale/currency`, пишется `TENANT_UPDATE` в `AuditLog`, и
 *     выставляется флаг `setupHotelProfile = true` с аудиторской записью
 *     `SETUP_PROGRESS_UPDATE` (Req 18.14, 18.18);
 *   - валюта навязывается сервером (`TENANT_CURRENCY = KZT`), клиентский
 *     ввод валюты игнорируется (Req 18.5, read-only).
 *
 * `Tenant`/`AuditLog` — глобальные таблицы (RLS не действует, design.md
 * §4.4), поэтому пишем через глобальный `prisma.$transaction`. Cross-
 * tenant закрыт `requireRole()` (tenant из URL) + явным `where: { id }`.
 */

export type HotelProfileActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: HotelProfileFieldErrors;
      readonly formError?: HotelProfileErrorKey;
    }
  | { readonly ok: true };

export async function saveHotelProfileAction(
  _prev: HotelProfileActionState,
  formData: FormData,
): Promise<HotelProfileActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = hotelProfileSchema.safeParse(
    rawHotelProfileFromFormData(formData),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const input = parsed.data;

  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.tenant.findUnique({
        where: { id: tenant.id },
        select: {
          name: true,
          timezone: true,
          defaultLocale: true,
          currency: true,
        },
      });

      await tx.tenant.update({
        where: { id: tenant.id },
        data: {
          name: input.name,
          timezone: input.timezone,
          defaultLocale: input.defaultLocale,
          // Валюта read-only в v1 (Req 18.5): фиксируем KZT независимо
          // от ввода клиента.
          currency: TENANT_CURRENCY,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "TENANT_UPDATE",
          entityType: "Tenant",
          entityId: tenant.id,
          outcome: "SUCCESS",
          payload: {
            before: before ?? null,
            after: {
              name: input.name,
              timezone: input.timezone,
              defaultLocale: input.defaultLocale,
              currency: TENANT_CURRENCY,
            },
          },
        },
      });

      // Шаг завершён → флаг + аудиторская запись Setup_Progress
      // (Req 18.14, 18.18) в той же транзакции.
      await setSetupFlag(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        step: "HOTEL_PROFILE",
        value: true,
      });
    });

    // Tenant-зависимые экраны (layout с названием отеля, дашборд, сам
    // визард) должны увидеть новые значения и обновлённый прогресс.
    revalidatePath(`/${tenant.slug}`, "layout");
    return { ok: true };
  } catch (err) {
    console.error("[onboarding:hotel-profile] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.profile.unknown",
    };
  }
}
