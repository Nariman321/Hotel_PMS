"use server";

import { revalidatePath } from "next/cache";

import { Prisma, prisma, withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { setSetupFlag } from "./setup-progress";
import {
  fieldErrorsFromZod,
  onboardingRoomTypeSchema,
  rawOnboardingRoomTypeFromFormData,
  type OnboardingRoomTypeErrorKey,
  type OnboardingRoomTypeFieldErrors,
} from "./room-types-validation";

/**
 * Hotel PMS — Server Actions шага ROOM_TYPES Onboarding_Wizard (task 9.3,
 * Req 18.7, 3.1, 3.2, 13.3, 13.4).
 *
 * Два экшена:
 *   - `addRoomTypeAction` — создаёт один Room_Type с названием на одном
 *     языке (Req 18.7). Внутри `withTenant` (RLS), с pre-check уникальности
 *     `code` и P2002 fallback, аудит `ROOM_TYPE_CREATE` в той же транзакции.
 *   - `completeRoomTypesStepAction` — завершает шаг: проверяет, что в
 *     тенанте ≥1 активный Room_Type, и ставит `setupRoomTypes = true` с
 *     аудиторской записью Setup_Progress (Req 18.14, 18.18).
 *
 * RBAC: HOTEL_OWNER своего тенанта; отказ — до любого Prisma-запроса
 * (Req 1.4, 2.11). Room_Type — tenant-scoped (RLS), создание идёт через
 * `withTenant`. Setup_Progress на глобальной `Tenant` — пишется через
 * `prisma.$transaction` (RLS не действует, design.md §4.4).
 */

export type AddRoomTypeActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: OnboardingRoomTypeFieldErrors;
      readonly formError?: OnboardingRoomTypeErrorKey;
    }
  | { readonly ok: true; readonly id: string };

export async function addRoomTypeAction(
  _prev: AddRoomTypeActionState,
  formData: FormData,
): Promise<AddRoomTypeActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const parsed = onboardingRoomTypeSchema.safeParse(
    rawOnboardingRoomTypeFromFormData(formData),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const input = parsed.data;

  try {
    // Pre-check уникальности code среди активных Room_Type — приятный UX
    // (`codeTaken` под input). P2002 ниже — defense-in-depth от гонки.
    const conflictId = await withTenant(tenant.id, async (tx) => {
      const existing = await tx.roomType.findFirst({
        where: { tenantId: tenant.id, code: input.code, deletedAt: null },
        select: { id: true },
      });
      return existing?.id ?? null;
    });
    if (conflictId) {
      return {
        ok: false,
        fieldErrors: { code: "errors.onboarding.roomType.codeTaken" },
      };
    }

    const created = await withTenant(tenant.id, async (tx) => {
      const roomType = await tx.roomType.create({
        data: {
          tenantId: tenant.id,
          code: input.code,
          baseCapacity: input.baseCapacity,
          bedType: input.bedType,
          // Один перевод на выбранном языке (Req 18.7). Остальные языки
          // дозаполняются позже в разделе «Номера».
          translations: {
            create: [
              {
                locale: input.nameLocale,
                name: input.name,
                description: input.description ?? null,
              },
            ],
          },
        },
        select: { id: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_TYPE_CREATE",
          entityType: "RoomType",
          entityId: roomType.id,
          outcome: "SUCCESS",
          payload: {
            code: input.code,
            baseCapacity: input.baseCapacity,
            bedType: input.bedType,
            via: "onboarding",
            translations: [
              {
                locale: input.nameLocale,
                name: input.name,
                hasDescription: input.description !== undefined,
              },
            ],
          },
        },
      });

      return roomType;
    });

    revalidatePath(`/${tenant.slug}/onboarding`);
    return { ok: true, id: created.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const rawTarget = err.meta?.target;
      const targets: readonly string[] = Array.isArray(rawTarget)
        ? rawTarget.filter((v): v is string => typeof v === "string")
        : typeof rawTarget === "string"
          ? [rawTarget]
          : [];
      if (err.code === "P2002" && targets.includes("code")) {
        return {
          ok: false,
          fieldErrors: { code: "errors.onboarding.roomType.codeTaken" },
        };
      }
    }
    console.error("[onboarding:room-type:add] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.onboarding.roomType.unknown",
    };
  }
}

/** Результат завершения шага ROOM_TYPES. */
export type CompleteRoomTypesStepResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly formError: OnboardingRoomTypeErrorKey };

/**
 * Завершает шаг ROOM_TYPES: требует ≥1 активного Room_Type (Req 18.7),
 * затем ставит флаг `setupRoomTypes = true` + аудит Setup_Progress
 * (Req 18.14, 18.18). Подсчёт идёт под RLS (`withTenant`), установка
 * флага — на глобальной `Tenant`.
 */
export async function completeRoomTypesStepAction(): Promise<CompleteRoomTypesStepResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  try {
    const count = await withTenant(tenant.id, async (tx) =>
      tx.roomType.count({
        where: { tenantId: tenant.id, deletedAt: null },
      }),
    );
    if (count < 1) {
      return {
        ok: false,
        formError: "errors.onboarding.roomType.needAtLeastOne",
      };
    }

    await prisma.$transaction(async (tx) => {
      await setSetupFlag(tx, {
        tenantId: tenant.id,
        userId: session.userId,
        step: "ROOM_TYPES",
        value: true,
      });
    });

    revalidatePath(`/${tenant.slug}`, "layout");
    return { ok: true };
  } catch (err) {
    console.error("[onboarding:room-types:complete] failed", err);
    return { ok: false, formError: "errors.onboarding.roomType.unknown" };
  }
}
