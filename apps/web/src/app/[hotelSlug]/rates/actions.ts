"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  createRatePlanSchema,
  fieldErrorsFromZod,
  isoDateToUtcDate,
  rawRatePlanFromFormData,
  shapeRatePlanInput,
  updateRatePlanSchema,
  type RatePlanErrorKey,
  type RatePlanFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Actions для Rate_Plan CRUD (task 3.3).
 *
 * Покрываемые требования:
 *   - Req 8.1   — HOTEL_OWNER создаёт/редактирует/удаляет Rate_Plan
 *                 в своём тенанте. Атрибуты: `roomTypeId`, диапазон
 *                 дат, `pricePerNight` в KZT `[0.01, 999 999 999.99]`
 *                 с двумя десятичными знаками.
 *   - Req 8.2   — `validFrom ≤ validTo`, длина диапазона ≤ 365
 *                 календарных дней.
 *   - Req 8.3   — невалидный диапазон или цена отклоняется БЕЗ
 *                 изменения состояния, локализованная ошибка.
 *   - Req 13.3, 13.4 — `AuditLog` пишется в той же транзакции;
 *                     события `RATE_PLAN_CREATE`, `RATE_PLAN_UPDATE`,
 *                     `RATE_PLAN_DELETE` (Req 13.1).
 *   - Req 23.x  — soft-delete через `deletedAt`, не физическое DELETE
 *                 (модель имеет `deletedAt` в design.md и schema.prisma).
 *
 * Авторизация. Все три экшена защищены `requireRole("HOTEL_OWNER")()`,
 * который выполняет аутентификацию + RBAC + cross-tenant проверку и
 * возвращает `AuthorizedSession` с `userId`. Эти ошибки бросаются ДО
 * любого Prisma-запроса (Req 1.4, 2.11) — таким образом неавторизованный
 * запрос не оставляет следов в БД и не меняет состояние.
 *
 * RECEPTIONIST намеренно НЕ допущен (Req 2.7: «запрещать изменение
 * тарифов»). HOUSEKEEPER аналогично запрещён (Req 2.8). SUPER_ADMIN
 * не входит в скоп — управление подписками SaaS живёт в task 3.7.
 *
 * Tenant-context. Все доменные запросы идут внутри
 * `withTenant(tenant.id, …)`, чтобы реально активировать RLS (роль
 * `app_user`, `SET LOCAL app.current_tenant_id`). Это даёт защиту
 * даже от багов на уровне приложения: даже если бы мы случайно
 * забыли фильтр `tenantId` в Prisma-where, RLS отрежет чужие строки
 * на уровне БД.
 *
 * P2002 mapping. Модель RatePlan не имеет ни обычных, ни partial
 * unique-индексов (см. `0001_init` и `0002_partial_unique_indexes`),
 * поэтому маппер `map-p2002.ts` не требуется. Pricing_Service сам
 * разрешает множественность Rate_Plan на пересекающихся диапазонах
 * через tie-breaker (Req 8.5–8.6) — design.md §Property 11.
 *
 * Идемпотентность. На стадии 3.3 формы CRUD — синхронные Server
 * Actions без идемпотентного ключа. `Idempotency-Key` потребуется
 * для денежных операций (Reservation/Folio/Charge/Payment, фазы
 * 4–6); добавлять его сюда было бы оверкиллом для админских CRUD.
 */

/**
 * Дискриминированный результат Server Action для `useFormState` (task 3.6).
 *
 *   - `undefined` — начальное состояние формы.
 *   - `{ ok: false, fieldErrors }` — валидация зарубила одно или
 *                                    несколько полей; UI рендерит
 *                                    сообщения под input'ами.
 *   - `{ ok: false, formError }`   — общая ошибка формы (Rate_Plan не
 *                                    найден, нежданный сбой Prisma).
 *   - `{ ok: true, id }`           — успех; UI закрывает диалог и
 *                                    обновляет таблицу. `revalidatePath`
 *                                    уже сбросил RSC-кеш списка.
 */
export type RatePlanActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: RatePlanFieldErrors;
      readonly formError?: RatePlanErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/**
 * `revalidatePath` для дашборда rates этого тенанта. Вынесено сюда,
 * чтобы три экшена использовали один и тот же путь без опечаток.
 */
function invalidateRatesPage(slug: string): void {
  revalidatePath(`/${slug}/rates`);
}

// =========================================================================
// createRatePlanAction
// =========================================================================

export async function createRatePlanAction(
  _prev: RatePlanActionState,
  formData: FormData,
): Promise<RatePlanActionState> {
  // RBAC + резолв тенанта (Req 8.1, 2.6). `requireRole` бросает
  // `AccessDeniedError` ДО любого Prisma-запроса (Req 1.4, 2.11).
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const raw = rawRatePlanFromFormData(formData);
  const parsed = createRatePlanSchema.safeParse(shapeRatePlanInput(raw));
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const input = parsed.data;
  const validFromDate = isoDateToUtcDate(input.validFrom);
  const validToDate = isoDateToUtcDate(input.validTo);

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      // Room_Type должен существовать в этом же тенанте и не быть
      // soft-deleted (Req 8.1: «привязкой к Room_Type»). Проверка
      // внутри транзакции, чтобы избежать TOCTOU между lookup и
      // create. RLS уже отрезает чужой тенант, но явный 404 даёт
      // понятную ошибку под input'ом.
      const roomType = await tx.roomType.findFirst({
        where: {
          id: input.roomTypeId,
          tenantId: tenant.id,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!roomType) {
        return {
          ok: false as const,
          fieldErrors: {
            roomTypeId: "errors.ratePlan.roomTypeNotFound",
          } as RatePlanFieldErrors,
        };
      }

      const ratePlan = await tx.ratePlan.create({
        data: {
          tenantId: tenant.id,
          roomTypeId: input.roomTypeId,
          name: input.name,
          validFrom: validFromDate,
          validTo: validToDate,
          // `positiveKztSchema` отдаёт `Decimal` — Prisma принимает
          // `Decimal` напрямую в `Decimal(15,2)` колонку. Передаём
          // строку `.toFixed(2)` как safety-net на случай, если
          // версия Prisma не приняла бы Decimal-инстанс.
          pricePerNight: input.pricePerNight.toFixed(2),
        },
        select: { id: true },
      });

      // AuditLog в той же транзакции (Req 13.3, 13.4). Откат любой
      // строки выше → откат AuditLog → корректное «всё или ничего».
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RATE_PLAN_CREATE",
          entityType: "RatePlan",
          entityId: ratePlan.id,
          outcome: "SUCCESS",
          payload: {
            name: input.name,
            roomTypeId: input.roomTypeId,
            validFrom: input.validFrom,
            validTo: input.validTo,
            pricePerNight: input.pricePerNight.toFixed(2),
          },
        },
      });

      return { ok: true as const, id: ratePlan.id };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: result.fieldErrors };
    }

    invalidateRatesPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[rate-plan:create] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.ratePlan.unknown",
    };
  }
}

// =========================================================================
// updateRatePlanAction
// =========================================================================

export async function updateRatePlanAction(
  _prev: RatePlanActionState,
  formData: FormData,
): Promise<RatePlanActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const raw = rawRatePlanFromFormData(formData);
  const shaped = shapeRatePlanInput(raw);
  const parsed = updateRatePlanSchema.safeParse({
    ...shaped,
    id: typeof raw.id === "string" ? raw.id : undefined,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZod(parsed.error);
    // Невалидный/отсутствующий id — формальный сбой формы; маппим в
    // form-level `notFound` (UI-копия точнее, чем «invalid input»).
    if (Object.keys(fieldErrors).length === 0) {
      return {
        ok: false,
        fieldErrors,
        formError: "errors.ratePlan.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }

  const input = parsed.data;
  const validFromDate = isoDateToUtcDate(input.validFrom);
  const validToDate = isoDateToUtcDate(input.validTo);

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      // Существование + tenant-принадлежность. RLS уже отрезает чужой
      // тенант на уровне БД, но явный 404 лучше тихого «не нашлось».
      const current = await tx.ratePlan.findFirst({
        where: { id: input.id, tenantId: tenant.id, deletedAt: null },
        select: {
          id: true,
          name: true,
          roomTypeId: true,
          validFrom: true,
          validTo: true,
          pricePerNight: true,
        },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.ratePlan.notFound" as const,
        };
      }

      // Если roomTypeId меняется — целевой Room_Type должен быть
      // active и того же тенанта (Req 8.1). При совпадении id
      // проверка избыточна: текущий Rate_Plan уже ссылается на
      // валидный тип (FK в БД), и soft-delete состояние Room_Type
      // на этот момент роли не играет — мы не «мигрируем» Rate_Plan
      // на новый тип.
      if (current.roomTypeId !== input.roomTypeId) {
        const roomType = await tx.roomType.findFirst({
          where: {
            id: input.roomTypeId,
            tenantId: tenant.id,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!roomType) {
          return {
            ok: false as const,
            fieldErrors: {
              roomTypeId: "errors.ratePlan.roomTypeNotFound",
            } as RatePlanFieldErrors,
          };
        }
      }

      await tx.ratePlan.update({
        where: { id: input.id },
        data: {
          name: input.name,
          roomTypeId: input.roomTypeId,
          validFrom: validFromDate,
          validTo: validToDate,
          pricePerNight: input.pricePerNight.toFixed(2),
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RATE_PLAN_UPDATE",
          entityType: "RatePlan",
          entityId: input.id,
          outcome: "SUCCESS",
          payload: {
            before: {
              name: current.name,
              roomTypeId: current.roomTypeId,
              // `Decimal` from Prisma — сериализуем в строку, чтобы
              // payload оставался стабильно валидным JSON.
              pricePerNight: current.pricePerNight.toString(),
              validFrom: current.validFrom.toISOString().slice(0, 10),
              validTo: current.validTo.toISOString().slice(0, 10),
            },
            after: {
              name: input.name,
              roomTypeId: input.roomTypeId,
              pricePerNight: input.pricePerNight.toFixed(2),
              validFrom: input.validFrom,
              validTo: input.validTo,
            },
          },
        },
      });

      return { ok: true as const, id: input.id };
    });

    if (!result.ok) {
      if ("fieldErrors" in result && result.fieldErrors) {
        return { ok: false, fieldErrors: result.fieldErrors };
      }
      return {
        ok: false,
        fieldErrors: {},
        formError: result.formError,
      };
    }

    invalidateRatesPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[rate-plan:update] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.ratePlan.unknown",
    };
  }
}

// =========================================================================
// deleteRatePlanAction
// =========================================================================

/**
 * Результат delete-экшена. Не использует `useFormState`: вызов идёт
 * напрямую из таблицы (button → action). Возвращает дискриминированный
 * union по `ok`.
 */
export type DeleteRatePlanResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly formError: RatePlanErrorKey };

/**
 * Soft-delete Rate_Plan (Req 23.x).
 *
 * Шаги внутри одной транзакции:
 *   1. найти Rate_Plan в своём тенанте, ещё не удалён;
 *   2. поставить `deletedAt = now()`;
 *   3. записать AuditLog `RATE_PLAN_DELETE`.
 *
 * Reservation НЕ имеет FK на Rate_Plan (Pricing_Service подбирает
 * applicable Rate_Plan динамически по Stay_Date), поэтому в отличие
 * от `deleteRoomAction` здесь нет блокировки по `referencedByReservation`.
 * Прошлые броски, чьи начисления Folio (LODGING) ссылаются на цену
 * этого Rate_Plan, остаются неизменными — Charge хранит сумму, а не
 * id Rate_Plan, поэтому soft-delete безопасен. Будущий пересчёт
 * (Req 8.4) не подберёт удалённый план благодаря фильтру
 * `deletedAt: null` в Pricing_Service (фаза 6, task 6.1).
 */
export async function deleteRatePlanAction(
  ratePlanId: string,
): Promise<DeleteRatePlanResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  // Базовая проверка формата id. RLS отрежет чужой тенант, но мы
  // хотим вернуть `notFound` без обращения к БД на явно невалидный
  // аргумент.
  if (typeof ratePlanId !== "string" || ratePlanId.length === 0) {
    return { ok: false, formError: "errors.ratePlan.notFound" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.ratePlan.findFirst({
        where: { id: ratePlanId, tenantId: tenant.id, deletedAt: null },
        select: {
          id: true,
          name: true,
          roomTypeId: true,
          validFrom: true,
          validTo: true,
          pricePerNight: true,
        },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.ratePlan.notFound" as const,
        };
      }

      await tx.ratePlan.update({
        where: { id: ratePlanId },
        data: { deletedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RATE_PLAN_DELETE",
          entityType: "RatePlan",
          entityId: ratePlanId,
          outcome: "SUCCESS",
          payload: {
            name: current.name,
            roomTypeId: current.roomTypeId,
            validFrom: current.validFrom.toISOString().slice(0, 10),
            validTo: current.validTo.toISOString().slice(0, 10),
            pricePerNight: current.pricePerNight.toString(),
          },
        },
      });

      return { ok: true as const, id: ratePlanId };
    });

    if (!result.ok) {
      return { ok: false, formError: result.formError };
    }

    invalidateRatesPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[rate-plan:delete] failed", err);
    return { ok: false, formError: "errors.ratePlan.unknown" };
  }
}
