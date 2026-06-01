"use server";

import { revalidatePath } from "next/cache";

import { withTenant } from "@hotel-pms/db";
import { todayIsoInTimezone } from "@hotel-pms/shared";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import {
  fieldErrorsFromZod,
  isoDateToUtcDate,
  makeCreateGuestSchema,
  makeUpdateGuestSchema,
  rawGuestFromFormData,
  shapeGuestInput,
  type GuestErrorKey,
  type GuestFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Actions для Guest CRUD (task 3.4).
 *
 * Покрываемые требования:
 *   - Req 7.1   — атрибуты Guest (ФИО 1..100, документ 1..32,
 *                 phone E.164, email RFC 5322 ≤254, dateOfBirth
 *                 1900..сегодня).
 *   - Req 7.3   — поиск/выбор Guest ограничен текущим тенантом
 *                 (RLS через `withTenant`).
 *   - Req 7.4   — пустые `lastName`/`firstName` отклоняются БЕЗ
 *                 изменения состояния.
 *   - Req 7.5   — невалидная/будущая/<1900 дата рождения отклоняется
 *                 БЕЗ изменения состояния.
 *   - Req 7.6, 7.7 — невалидные email/телефон отклоняются БЕЗ
 *                    изменения состояния.
 *   - Req 7.8   — RECEPTIONIST и HOTEL_OWNER могут редактировать Guest.
 *                 По правилам RBAC из design.md §16, обе роли создают
 *                 и редактируют Guest (RECEPTIONIST как часть стойки
 *                 регистрации, HOTEL_OWNER в полном объёме).
 *   - Req 13.3, 13.4 — `AuditLog` пишется в той же транзакции;
 *                     события `GUEST_CREATE`, `GUEST_UPDATE`.
 *   - Req 12.13 — локализованные сообщения с fallback на ru.
 *
 * Авторизация. Оба экшена защищены `requireRole("HOTEL_OWNER",
 * "RECEPTIONIST")()`, который выполняет аутентификацию + RBAC +
 * cross-tenant проверку и возвращает `AuthorizedSession` с `userId`.
 * Эти ошибки бросаются ДО любого Prisma-запроса (Req 1.4, 2.11) —
 * таким образом неавторизованный запрос не оставляет следов в БД и
 * не меняет состояние. HOUSEKEEPER и SUPER_ADMIN намеренно не
 * допущены: HOUSEKEEPER ограничен Housekeeping_Status (Req 2.8),
 * SUPER_ADMIN не работает с PII конкретного тенанта.
 *
 * Tenant-context. Все доменные запросы идут внутри
 * `withTenant(tenant.id, …)`, чтобы реально активировать RLS (роль
 * `app_user`, `SET LOCAL app.current_tenant_id`). Это даёт защиту
 * даже от багов на уровне приложения: даже если бы мы случайно
 * забыли фильтр `tenantId` в Prisma-where, RLS отрежет чужие строки
 * на уровне БД (Req 7.3).
 *
 * Delete. Task 3.4 формулирует только «create / update». Удаление
 * Guest не поддерживается на уровне Server Actions: Req 21.3
 * предписывает анонимизацию, а не физическое удаление, и реализуется
 * отдельно в task 15.2 (фаза 15). Соответственно `deleteGuestAction`
 * здесь не определён осознанно.
 *
 * P2002 mapping. Модель Guest НЕ имеет ни обычных, ни партициальных
 * unique-индексов (только обычные `@@index` для поиска, см.
 * `schema.prisma`). Дедупликация по ФИО/телефону/email не
 * принудительная: реальные операции на стойке регистрации могут
 * легитимно создать «дубль» (например, RECEPTIONIST не нашёл
 * существующего гостя через поиск). Поэтому маппер `map-p2002.ts` для
 * Guest не нужен — никакая insert-операция не может уронить P2002.
 *
 * Audit payload и PII. Поля `email`/`phone` хранятся в payload как
 * есть. Маскирование email в AuditLog (`i***@d***.kz`, Req 19.27)
 * вынесено в задачу 15.4 (фаза 15) — там оно реализуется
 * централизованно для всех событий. Здесь сохраняем оригинальные
 * значения, как это делает `register-tenant` для `ownerEmail` —
 * payload остаётся доступен только HOTEL_OWNER того же тенанта
 * (Req 13.5).
 *
 * Идемпотентность. На стадии 3.4 формы CRUD — синхронные Server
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
 *   - `{ ok: false, formError }`   — общая ошибка формы (Guest не
 *                                    найден, нежданный сбой Prisma).
 *   - `{ ok: true, id }`           — успех; UI закрывает диалог и
 *                                    обновляет таблицу. `revalidatePath`
 *                                    уже сбросил RSC-кеш списка.
 */
export type GuestActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: GuestFieldErrors;
      readonly formError?: GuestErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/**
 * `revalidatePath` для дашборда guests этого тенанта. Вынесено сюда,
 * чтобы оба экшена использовали один и тот же путь без опечаток.
 */
function invalidateGuestsPage(slug: string): void {
  revalidatePath(`/${slug}/guests`);
}

/**
 * Сегодня в часовом поясе тенанта в формате `YYYY-MM-DD` (Req 7.5).
 * Используется как верхняя граница `dateOfBirth`. Если у тенанта нет
 * сохранённого timezone — fallback на `Asia/Almaty` (Req 12.11) внутри
 * `todayIsoInTimezone`.
 */
function todayIsoInTenantTz(timezone: string | null | undefined): string {
  return todayIsoInTimezone(timezone ?? undefined);
}

// =========================================================================
// createGuestAction
// =========================================================================

export async function createGuestAction(
  _prev: GuestActionState,
  formData: FormData,
): Promise<GuestActionState> {
  // RBAC + резолв тенанта (Req 7.8, 2.6, 2.7). `requireRole` бросает
  // `AccessDeniedError` ДО любого Prisma-запроса (Req 1.4, 2.11).
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const todayIso = todayIsoInTenantTz(tenant.timezone);
  const schema = makeCreateGuestSchema({ todayIso });

  const raw = rawGuestFromFormData(formData);
  const parsed = schema.safeParse(shapeGuestInput(raw));
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const input = parsed.data;
  // Req 7.5 / schema.prisma `@db.Date`: храним dateOfBirth как UTC
  // midnight, чтобы Postgres `DATE` колонка не сдвигала календарную
  // дату из-за TZ. Та же стратегия в RatePlan (task 3.3).
  const dateOfBirth = input.dateOfBirth
    ? isoDateToUtcDate(input.dateOfBirth)
    : null;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const guest = await tx.guest.create({
        data: {
          tenantId: tenant.id,
          lastName: input.lastName,
          firstName: input.firstName,
          middleName: input.middleName ?? null,
          dateOfBirth,
          documentType: input.documentType ?? null,
          documentNumber: input.documentNumber ?? null,
          citizenship: input.citizenship ?? null,
          phone: input.phone ?? null,
          email: input.email ?? null,
        },
        select: { id: true },
      });

      // AuditLog в той же транзакции (Req 13.3, 13.4). Откат любой
      // строки выше → откат AuditLog → корректное «всё или ничего».
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "GUEST_CREATE",
          entityType: "Guest",
          entityId: guest.id,
          outcome: "SUCCESS",
          payload: {
            lastName: input.lastName,
            firstName: input.firstName,
            middleName: input.middleName ?? null,
            dateOfBirth: input.dateOfBirth ?? null,
            documentType: input.documentType ?? null,
            documentNumber: input.documentNumber ?? null,
            citizenship: input.citizenship ?? null,
            phone: input.phone ?? null,
            email: input.email ?? null,
          },
        },
      });

      return { id: guest.id };
    });

    invalidateGuestsPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[guest:create] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.guest.unknown",
    };
  }
}

// =========================================================================
// updateGuestAction
// =========================================================================

export async function updateGuestAction(
  _prev: GuestActionState,
  formData: FormData,
): Promise<GuestActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const todayIso = todayIsoInTenantTz(tenant.timezone);
  const schema = makeUpdateGuestSchema({ todayIso });

  const raw = rawGuestFromFormData(formData);
  const shaped = shapeGuestInput(raw);
  const parsed = schema.safeParse({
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
        formError: "errors.guest.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }

  const input = parsed.data;
  const dateOfBirth = input.dateOfBirth
    ? isoDateToUtcDate(input.dateOfBirth)
    : null;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      // Существование + tenant-принадлежность. RLS уже отрезает чужой
      // тенант на уровне БД (Req 7.3), но явный 404 лучше тихого
      // «не нашлось». Анонимизированный Guest (Req 21.3) тоже
      // возвращается этим запросом — его данные можно обновить
      // только теоретически, но на уровне политики (фаза 15) UI
      // спрячет такого гостя; здесь не блокируем явно, чтобы не
      // дублировать логику.
      const current = await tx.guest.findFirst({
        where: { id: input.id, tenantId: tenant.id },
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
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.guest.notFound" as const,
        };
      }

      await tx.guest.update({
        where: { id: input.id },
        data: {
          lastName: input.lastName,
          firstName: input.firstName,
          middleName: input.middleName ?? null,
          dateOfBirth,
          documentType: input.documentType ?? null,
          documentNumber: input.documentNumber ?? null,
          citizenship: input.citizenship ?? null,
          phone: input.phone ?? null,
          email: input.email ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "GUEST_UPDATE",
          entityType: "Guest",
          entityId: input.id,
          outcome: "SUCCESS",
          payload: {
            before: {
              lastName: current.lastName,
              firstName: current.firstName,
              middleName: current.middleName,
              dateOfBirth: current.dateOfBirth
                ? current.dateOfBirth.toISOString().slice(0, 10)
                : null,
              documentType: current.documentType,
              documentNumber: current.documentNumber,
              citizenship: current.citizenship,
              phone: current.phone,
              email: current.email,
            },
            after: {
              lastName: input.lastName,
              firstName: input.firstName,
              middleName: input.middleName ?? null,
              dateOfBirth: input.dateOfBirth ?? null,
              documentType: input.documentType ?? null,
              documentNumber: input.documentNumber ?? null,
              citizenship: input.citizenship ?? null,
              phone: input.phone ?? null,
              email: input.email ?? null,
            },
          },
        },
      });

      return { ok: true as const, id: input.id };
    });

    if (!result.ok) {
      return {
        ok: false,
        fieldErrors: {},
        formError: result.formError,
      };
    }

    invalidateGuestsPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[guest:update] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.guest.unknown",
    };
  }
}
