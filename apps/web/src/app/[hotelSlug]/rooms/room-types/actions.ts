"use server";

import { revalidatePath } from "next/cache";

import { Prisma, withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { mapP2002ToRoomTypeFieldErrors } from "./map-p2002";
import {
  createRoomTypeSchema,
  fieldErrorsFromZod,
  rawRoomTypeFromFormData,
  shapeRoomTypeInput,
  SUPPORTED_LOCALES,
  updateRoomTypeSchema,
  type RoomTypeErrorKey,
  type RoomTypeFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Actions для Room_Type CRUD (task 3.1).
 *
 * Покрываемые требования:
 *   - Req 3.1   — HOTEL_OWNER создаёт/редактирует/удаляет Room_Type
 *                 в своём тенанте.
 *   - Req 3.2   — атрибуты code (`[A-Z0-9_]{1,32}`), name/description
 *                 на ru/kk/en, baseCapacity 1..10, bedType.
 *   - Req 3.3   — уникальность code в пределах тенанта среди active
 *                 (partial unique index `RoomType_tenantId_code_active_key`
 *                 + P2002 fallback на гонку pre-check ↔ insert).
 *   - Req 3.4   — fallback на ru при выводе (UI-уровень, опирается на
 *                 опциональность kk/en и обязательность ru здесь).
 *   - Req 3.9   — невалидный атрибут отклоняется БЕЗ изменения состояния.
 *   - Req 3.10  — попытка удалить Room_Type, на который ссылается
 *                 хотя бы один active Room, отклоняется.
 *   - Req 13.3, 13.4 — `AuditLog` пишется в той же транзакции;
 *                     события `ROOM_TYPE_CREATE`, `ROOM_TYPE_UPDATE`,
 *                     `ROOM_TYPE_DELETE` (последний — с outcome=SUCCESS
 *                     или FAILURE).
 *   - Req 23.x  — soft-delete через `deletedAt`, не физическое DELETE.
 *
 * Авторизация. Все три экшена защищены `requireRole("HOTEL_OWNER")()`,
 * который выполняет аутентификацию + RBAC + cross-tenant проверку и
 * возвращает `AuthorizedSession` с `userId`. Эти ошибки бросаются ДО
 * любого Prisma-запроса (Req 1.4, 2.11) — таким образом неавторизованный
 * запрос не оставляет следов в БД и не меняет состояние.
 *
 * Tenant-context. Все доменные запросы идут внутри `withTenant(tenant.id, …)`,
 * чтобы реально активировать RLS (роль `app_user`, `SET LOCAL
 * app.current_tenant_id`). Это даёт защиту даже от багов на уровне
 * приложения: даже если бы мы случайно забыли фильтр `tenantId` в
 * Prisma-where, RLS отрежет чужие строки на уровне БД.
 *
 * Идемпотентность. На стадии 3.1 формы CRUD — синхронные Server Actions
 * без идемпотентного ключа. `Idempotency-Key` потребуется для денежных
 * операций (Reservation/Folio/Charge/Payment, фазы 4–6); добавлять его
 * сюда было бы оверкиллом для админских CRUD.
 */

/**
 * Дискриминированный результат Server Action для `useFormState` (task 3.6).
 *
 *   - `undefined` — начальное состояние формы.
 *   - `{ ok: false, fieldErrors }` — валидация зарубила одно или
 *                                    несколько полей; UI рендерит
 *                                    сообщения под input'ами.
 *   - `{ ok: false, formError }`   — общая ошибка формы (нежданный сбой
 *                                    Prisma, Room_Type не найден,
 *                                    ссылается Room и т. п.).
 *   - `{ ok: true, id }`           — успех; UI закрывает диалог и
 *                                    обновляет таблицу. `revalidatePath`
 *                                    уже сбросил RSC-кеш списка.
 */
export type RoomTypeActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: RoomTypeFieldErrors;
      readonly formError?: RoomTypeErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/**
 * Готовит i18n-payload для `RoomTypeTranslation` create/createMany. Все
 * три locale просматриваются в каноническом порядке `ru/kk/en`; locale
 * без `name` пропускается (соответствует опциональности kk/en в
 * валидаторе и Req 3.4).
 */
function translationsRowsFromInput(input: {
  readonly names: {
    readonly ru?: string;
    readonly kk?: string;
    readonly en?: string;
  };
  readonly description?: {
    readonly ru?: string;
    readonly kk?: string;
    readonly en?: string;
  };
}): ReadonlyArray<{
  locale: "ru" | "kk" | "en";
  name: string;
  description: string | null;
}> {
  const rows: Array<{
    locale: "ru" | "kk" | "en";
    name: string;
    description: string | null;
  }> = [];
  for (const locale of SUPPORTED_LOCALES) {
    const name = input.names[locale];
    if (!name) {
      continue;
    }
    rows.push({
      locale,
      name,
      description: input.description?.[locale] ?? null,
    });
  }
  return rows;
}

/**
 * Cериализуемый snapshot translations для AuditLog payload. Сами
 * description-тексты не пишем (могут быть длинными и содержать PII в
 * будущем) — фиксируем только наличие.
 */
function auditTranslationsSnapshot(
  rows: ReadonlyArray<{
    locale: "ru" | "kk" | "en";
    name: string;
    description: string | null;
  }>,
): Array<{
  locale: "ru" | "kk" | "en";
  name: string;
  hasDescription: boolean;
}> {
  return rows.map(({ locale, name, description }) => ({
    locale,
    name,
    hasDescription: description !== null,
  }));
}

/**
 * `revalidatePath` для дашборда room-types этого тенанта. Вынесено
 * сюда, чтобы три экшена использовали один и тот же путь без опечаток.
 */
function invalidateRoomTypesPage(slug: string): void {
  revalidatePath(`/${slug}/rooms/room-types`);
}

// =========================================================================
// createRoomTypeAction
// =========================================================================

export async function createRoomTypeAction(
  _prev: RoomTypeActionState,
  formData: FormData,
): Promise<RoomTypeActionState> {
  // RBAC + резолв тенанта (Req 3.1, 2.6). `requireRole` бросает
  // `AccessDeniedError` ДО любого Prisma-запроса (Req 1.4, 2.11).
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const raw = rawRoomTypeFromFormData(formData);
  const parsed = createRoomTypeSchema.safeParse(shapeRoomTypeInput(raw));
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const input = parsed.data;
  const translations = translationsRowsFromInput(input);

  try {
    // Pre-check уникальности code среди active room types — даёт более
    // приятный UX (`codeTaken` сразу под input), чем ловля P2002 после
    // транзакции. P2002 ниже остаётся как defense-in-depth от гонки.
    const conflictId = await withTenant(tenant.id, async (tx) => {
      const existing = await tx.roomType.findFirst({
        where: {
          tenantId: tenant.id,
          code: input.code,
          deletedAt: null,
        },
        select: { id: true },
      });
      return existing?.id ?? null;
    });
    if (conflictId) {
      return {
        ok: false,
        fieldErrors: { code: "errors.roomType.codeTaken" },
      };
    }

    const created = await withTenant(tenant.id, async (tx) => {
      const roomType = await tx.roomType.create({
        data: {
          tenantId: tenant.id,
          code: input.code,
          baseCapacity: input.baseCapacity,
          bedType: input.bedType,
          translations: {
            create: translations.map((row) => ({
              locale: row.locale,
              name: row.name,
              description: row.description,
            })),
          },
        },
        select: { id: true },
      });

      // AuditLog в той же транзакции (Req 13.3, 13.4). Откат любой
      // строки выше → откат AuditLog → корректное «всё или ничего».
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
            translations: auditTranslationsSnapshot(translations),
          },
        },
      });

      return roomType;
    });

    invalidateRoomTypesPage(tenant.slug);
    return { ok: true, id: created.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const fieldErrors = mapP2002ToRoomTypeFieldErrors(err);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }
    }
    console.error("[room-type:create] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.roomType.unknown",
    };
  }
}

// =========================================================================
// updateRoomTypeAction
// =========================================================================

export async function updateRoomTypeAction(
  _prev: RoomTypeActionState,
  formData: FormData,
): Promise<RoomTypeActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const raw = rawRoomTypeFromFormData(formData);
  const shaped = shapeRoomTypeInput(raw);
  const parsed = updateRoomTypeSchema.safeParse({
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
        formError: "errors.roomType.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }

  const input = parsed.data;
  const translations = translationsRowsFromInput(input);

  try {
    // Pre-check уникальности code среди active room type'ов ИНОГО id:
    // если пользователь меняет код на занятый чужой — отказ.
    const conflictId = await withTenant(tenant.id, async (tx) => {
      const existing = await tx.roomType.findFirst({
        where: {
          tenantId: tenant.id,
          code: input.code,
          deletedAt: null,
          NOT: { id: input.id },
        },
        select: { id: true },
      });
      return existing?.id ?? null;
    });
    if (conflictId) {
      return {
        ok: false,
        fieldErrors: { code: "errors.roomType.codeTaken" },
      };
    }

    const result = await withTenant(tenant.id, async (tx) => {
      // Существование + tenant-принадлежность. RLS уже отрезает чужой
      // тенант на уровне БД, но явный 404 лучше тихого «не нашлось».
      const current = await tx.roomType.findFirst({
        where: { id: input.id, tenantId: tenant.id, deletedAt: null },
        select: { id: true, code: true, baseCapacity: true, bedType: true },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.roomType.notFound" as const,
        };
      }

      await tx.roomType.update({
        where: { id: input.id },
        data: {
          code: input.code,
          baseCapacity: input.baseCapacity,
          bedType: input.bedType,
        },
      });

      // Translations: deleteMany + createMany даёт детерминированное
      // состояние — не нужно дифать, что было/что стало. Объём данных
      // <= 3 строк/сущность, стоимость незаметна.
      await tx.roomTypeTranslation.deleteMany({
        where: { roomTypeId: input.id },
      });
      if (translations.length > 0) {
        await tx.roomTypeTranslation.createMany({
          data: translations.map((row) => ({
            roomTypeId: input.id,
            locale: row.locale,
            name: row.name,
            description: row.description,
          })),
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_TYPE_UPDATE",
          entityType: "RoomType",
          entityId: input.id,
          outcome: "SUCCESS",
          payload: {
            before: {
              code: current.code,
              baseCapacity: current.baseCapacity,
              bedType: current.bedType,
            },
            after: {
              code: input.code,
              baseCapacity: input.baseCapacity,
              bedType: input.bedType,
              translations: auditTranslationsSnapshot(translations),
            },
          },
        },
      });

      return { ok: true as const, id: input.id };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    invalidateRoomTypesPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const fieldErrors = mapP2002ToRoomTypeFieldErrors(err);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }
    }
    console.error("[room-type:update] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.roomType.unknown",
    };
  }
}

// =========================================================================
// deleteRoomTypeAction
// =========================================================================

/**
 * Результат delete-экшена. Не использует `useFormState`: вызов идёт
 * напрямую из таблицы (button → action). Возвращает дискриминированный
 * union по `ok`.
 */
export type DeleteRoomTypeResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly formError: RoomTypeErrorKey };

/**
 * Soft-delete Room_Type (Req 3.10, Req 23.x).
 *
 * Шаги внутри одной транзакции:
 *   1. найти room type'а в своём тенанте, ещё не удалён;
 *   2. подсчитать active Room с этим `roomTypeId` (deletedAt IS NULL).
 *      Если хотя бы один — отказ `referencedByRoom` (Req 3.10);
 *   3. поставить `deletedAt = now()`;
 *   4. записать AuditLog `ROOM_TYPE_DELETE`.
 *
 * Транзакция нужна, чтобы между шагом 2 (count) и шагом 3 (update)
 * никто не успел добавить Room. Под уровнем изоляции `READ COMMITTED`
 * (дефолт Postgres) этого недостаточно для строгой защиты от гонки —
 * параллельная вставка Room с этим `roomTypeId` теоретически могла бы
 * пройти ровно после нашего `count` и до нашего `update`. На уровне
 * приложения мы принимаем этот риск как минорный (HOTEL_OWNER редко
 * удаляет Room_Type параллельно с RECEPTIONIST'ом, добавляющим Room
 * той же категории). Defence-in-depth: задача 3.2 (`createRoomAction`)
 * проверяет, что `roomTypeId` не soft-deleted, прежде чем создать Room,
 * — даже если гонка случилась, вновь созданный Room окажется привязан
 * к удалённому Room_Type'у только для AuditLog'а, а не для бизнес-логики.
 */
export async function deleteRoomTypeAction(
  roomTypeId: string,
): Promise<DeleteRoomTypeResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  // Базовая проверка формата id. RLS отрежет чужой тенант, но мы хотим
  // вернуть `notFound` без обращения к БД на явно невалидный аргумент.
  if (typeof roomTypeId !== "string" || roomTypeId.length === 0) {
    return { ok: false, formError: "errors.roomType.notFound" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.roomType.findFirst({
        where: { id: roomTypeId, tenantId: tenant.id, deletedAt: null },
        select: { id: true, code: true },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.roomType.notFound" as const,
        };
      }

      const referencingRooms = await tx.room.count({
        where: {
          tenantId: tenant.id,
          roomTypeId,
          deletedAt: null,
        },
      });
      if (referencingRooms > 0) {
        // Req 3.10: операция отклоняется, состояние не изменяется.
        // AuditLog с outcome=FAILURE: попытки удаления оставляют след в
        // журнале (Req 13.3, 13.4) — это полезно для расследований.
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            userId: session.userId,
            eventType: "ROOM_TYPE_DELETE",
            entityType: "RoomType",
            entityId: roomTypeId,
            outcome: "FAILURE",
            payload: {
              reason: "referenced_by_room",
              activeRoomCount: referencingRooms,
              code: current.code,
            },
          },
        });
        return {
          ok: false as const,
          formError: "errors.roomType.referencedByRoom" as const,
        };
      }

      await tx.roomType.update({
        where: { id: roomTypeId },
        data: { deletedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_TYPE_DELETE",
          entityType: "RoomType",
          entityId: roomTypeId,
          outcome: "SUCCESS",
          payload: { code: current.code },
        },
      });

      return { ok: true as const, id: roomTypeId };
    });

    if (!result.ok) {
      return { ok: false, formError: result.formError };
    }

    invalidateRoomTypesPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[room-type:delete] failed", err);
    return { ok: false, formError: "errors.roomType.unknown" };
  }
}
