"use server";

import { revalidatePath } from "next/cache";

import { Prisma, prisma, withTenant } from "@hotel-pms/db";

import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { evaluateRoomLimit } from "./plan-limit";
import { mapP2002ToRoomFieldErrors } from "./map-p2002";
import {
  createRoomSchema,
  fieldErrorsFromZod,
  rawRoomFromFormData,
  ROOM_INITIAL_HOUSEKEEPING_STATUS,
  shapeRoomInput,
  updateRoomSchema,
  type RoomErrorKey,
  type RoomFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Actions для Room CRUD (task 3.2).
 *
 * Покрываемые требования:
 *   - Req 3.5   — HOTEL_OWNER создаёт/редактирует/удаляет Room в своём
 *                 тенанте.
 *   - Req 3.6   — атрибуты `number` (1..10), `roomTypeId` (FK на active
 *                 Room_Type), `floor` (−5..200), `housekeepingStatus`
 *                 (init на сервере).
 *   - Req 3.7   — уникальность `number` в пределах тенанта (partial
 *                 unique index `Room_tenantId_number_active_key`
 *                 + P2002 fallback на гонку pre-check ↔ insert).
 *   - Req 3.8   — initial Housekeeping_Status = `CLEAN` при create. Не
 *                 принимаем из формы.
 *   - Req 3.9   — невалидный атрибут отклоняется БЕЗ изменения состояния.
 *   - Req 3.11  — попытка удалить Room, на который ссылается активное
 *                 Reservation (`BOOKED` или `CHECKED_IN`), отклоняется.
 *   - Req 11.5  — создание Room сверх лимита `Subscription_Plan` тенанта
 *                 (`currentRoomCount >= roomLimit`) отклоняется с
 *                 локализованным предупреждением, состояние не меняется.
 *   - Req 13.3, 13.4 — `AuditLog` пишется в той же транзакции; события
 *                     `ROOM_CREATE`, `ROOM_UPDATE`, `ROOM_DELETE`
 *                     (последний — с outcome SUCCESS или FAILURE).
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
 * Subscription_Plan лимит на число Room (Req 11.5) реализован в
 * `createRoomAction` (task 3.8): перед созданием Room считаем число
 * активных Room тенанта внутри той же транзакции и сравниваем с
 * `roomLimit` действующего плана (читается из глобальной таблицы
 * `SubscriptionPlan` через глобальный `prisma`, т.к. план — global,
 * RLS на нём нет, см. design.md §4.4). При `currentRoomCount >=
 * roomLimit` создание отклоняется с `errors.room.roomLimitReached`,
 * состояние не меняется. Тенант без назначенного плана не ограничивается.
 */

/**
 * Дискриминированный результат Server Action для `useFormState` (task 3.6).
 *
 *   - `undefined` — начальное состояние формы.
 *   - `{ ok: false, fieldErrors }` — валидация зарубила одно или
 *                                    несколько полей; UI рендерит
 *                                    сообщения под input'ами.
 *   - `{ ok: false, formError }`   — общая ошибка формы (Room не
 *                                    найден, ссылается активное
 *                                    Reservation, нежданный сбой Prisma).
 *   - `{ ok: true, id }`           — успех; UI закрывает диалог и
 *                                    обновляет таблицу. `revalidatePath`
 *                                    уже сбросил RSC-кеш списка.
 */
export type RoomActionState =
  | undefined
  | {
      readonly ok: false;
      readonly fieldErrors: RoomFieldErrors;
      readonly formError?: RoomErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/**
 * `revalidatePath` для дашборда rooms этого тенанта. Вынесено сюда,
 * чтобы три экшена использовали один и тот же путь без опечаток.
 */
function invalidateRoomsPage(slug: string): void {
  revalidatePath(`/${slug}/rooms`);
}

/**
 * Активные Reservation_Status, которые блокируют delete Room (Req 3.11).
 *
 * Req 3.11 явно перечисляет `BOOKED` и `CHECKED_IN`. `PROVISIONAL`
 * сюда не входит — это пред-подтверждённое бронирование с TTL 30 минут
 * (Req 17.13, 17.31), worker `provisional-expire` в фазе 14 переведёт
 * его в `CANCELLED`, если пользователь не подтвердит почту. Включать
 * `PROVISIONAL` в delete-блок означало бы блокировать HOTEL_OWNER из-за
 * чужих неподтверждённых попыток брони — это противоречит intent'у
 * «активная бронь» в Req 3.11.
 */
const ACTIVE_RESERVATION_STATUSES_FOR_DELETE_BLOCK = [
  "BOOKED",
  "CHECKED_IN",
] as const;

// =========================================================================
// createRoomAction
// =========================================================================

export async function createRoomAction(
  _prev: RoomActionState,
  formData: FormData,
): Promise<RoomActionState> {
  // RBAC + резолв тенанта (Req 3.5, 2.6). `requireRole` бросает
  // `AccessDeniedError` ДО любого Prisma-запроса (Req 1.4, 2.11).
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const raw = rawRoomFromFormData(formData);
  const parsed = createRoomSchema.safeParse(shapeRoomInput(raw));
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  const input = parsed.data;

  // Req 11.5: лимит Room из действующего Subscription_Plan тенанта.
  // Tenant и SubscriptionPlan — глобальные таблицы (RLS нет), читаем
  // через глобальный `prisma`. `roomLimit === null` → план не назначен,
  // ограничение не применяется (см. `evaluateRoomLimit`).
  let planRoomLimit: number | null = null;
  try {
    const tenantWithPlan = await prisma.tenant.findUnique({
      where: { id: tenant.id },
      select: { subscriptionPlan: { select: { roomLimit: true } } },
    });
    planRoomLimit = tenantWithPlan?.subscriptionPlan?.roomLimit ?? null;
  } catch (err) {
    console.error("[room:create] plan lookup failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.room.unknown",
    };
  }

  try {
    // Pre-check уникальности number среди active rooms — даёт более
    // приятный UX (`numberTaken` сразу под input), чем ловля P2002
    // после транзакции. P2002 ниже остаётся как defense-in-depth
    // от гонки.
    const conflictId = await withTenant(tenant.id, async (tx) => {
      const existing = await tx.room.findFirst({
        where: {
          tenantId: tenant.id,
          number: input.number,
          deletedAt: null,
        },
        select: { id: true },
      });
      return existing?.id ?? null;
    });
    if (conflictId) {
      return {
        ok: false,
        fieldErrors: { number: "errors.room.numberTaken" },
      };
    }

    const result = await withTenant(tenant.id, async (tx) => {
      // Room_Type должен существовать в этом же тенанте и не быть
      // soft-deleted (Req 3.6: ссылка на Room_Type). Проверка внутри
      // транзакции, чтобы избежать TOCTOU между lookup и create.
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
            roomTypeId: "errors.room.roomTypeNotFound",
          } as RoomFieldErrors,
        };
      }

      // Req 11.5: enforcement лимита Room. Считаем активные Room
      // тенанта ВНУТРИ транзакции (свежий снимок) и сравниваем с
      // лимитом плана. При достижении лимита — отказ без создания.
      // Под READ COMMITTED это не абсолютная защита от гонки двух
      // параллельных create, но для админского сценария добавления
      // номеров риск минорный и приемлемый (та же логика, что у
      // delete-проверок Room/Room_Type).
      const decision = evaluateRoomLimit(
        await tx.room.count({
          where: { tenantId: tenant.id, deletedAt: null },
        }),
        planRoomLimit,
      );
      if (!decision.allowed) {
        return {
          ok: false as const,
          formError: "errors.room.roomLimitReached" as const,
        };
      }

      const room = await tx.room.create({
        data: {
          tenantId: tenant.id,
          number: input.number,
          roomTypeId: input.roomTypeId,
          floor: input.floor,
          // Req 3.8: initial Housekeeping_Status = CLEAN. НЕ принимаем
          // это значение из формы.
          housekeepingStatus: ROOM_INITIAL_HOUSEKEEPING_STATUS,
        },
        select: { id: true },
      });

      // AuditLog в той же транзакции (Req 13.3, 13.4). Откат любой
      // строки выше → откат AuditLog → корректное «всё или ничего».
      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_CREATE",
          entityType: "Room",
          entityId: room.id,
          outcome: "SUCCESS",
          payload: {
            number: input.number,
            roomTypeId: input.roomTypeId,
            floor: input.floor,
            housekeepingStatus: ROOM_INITIAL_HOUSEKEEPING_STATUS,
          },
        },
      });

      return { ok: true as const, id: room.id };
    });

    if (!result.ok) {
      // Лимит плана (Req 11.5) → form-level ошибка; иные провалы
      // (roomTypeNotFound) приходят как fieldErrors.
      if ("formError" in result && result.formError) {
        return { ok: false, fieldErrors: {}, formError: result.formError };
      }
      return { ok: false, fieldErrors: result.fieldErrors ?? {} };
    }

    invalidateRoomsPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const fieldErrors = mapP2002ToRoomFieldErrors(err);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }
    }
    console.error("[room:create] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.room.unknown",
    };
  }
}

// =========================================================================
// updateRoomAction
// =========================================================================

export async function updateRoomAction(
  _prev: RoomActionState,
  formData: FormData,
): Promise<RoomActionState> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  const raw = rawRoomFromFormData(formData);
  const shaped = shapeRoomInput(raw);
  const parsed = updateRoomSchema.safeParse({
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
        formError: "errors.room.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }

  const input = parsed.data;

  try {
    // Pre-check уникальности number среди active room'ов ИНОГО id:
    // если пользователь меняет номер на занятый чужим Room — отказ.
    const conflictId = await withTenant(tenant.id, async (tx) => {
      const existing = await tx.room.findFirst({
        where: {
          tenantId: tenant.id,
          number: input.number,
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
        fieldErrors: { number: "errors.room.numberTaken" },
      };
    }

    const result = await withTenant(tenant.id, async (tx) => {
      // Существование + tenant-принадлежность. RLS уже отрезает чужой
      // тенант на уровне БД, но явный 404 лучше тихого «не нашлось».
      const current = await tx.room.findFirst({
        where: { id: input.id, tenantId: tenant.id, deletedAt: null },
        select: {
          id: true,
          number: true,
          roomTypeId: true,
          floor: true,
          housekeepingStatus: true,
        },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.room.notFound" as const,
        };
      }

      // Если roomTypeId меняется — целевой Room_Type должен быть
      // active и того же тенанта (Req 3.6). При совпадении id
      // проверка избыточна: текущий Room уже ссылается на валидный
      // тип (FK в БД), и Soft-delete состояние Room_Type на этот
      // момент роли не играет — мы не «мигрируем» Room на новый тип.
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
              roomTypeId: "errors.room.roomTypeNotFound",
            } as RoomFieldErrors,
          };
        }
      }

      // Req 3.8: housekeepingStatus НЕ изменяется через update Room —
      // это отдельный flow housekeeping (фаза 7). Сохраняем текущий
      // статус неявно: omit поля в data → Prisma его не трогает.
      await tx.room.update({
        where: { id: input.id },
        data: {
          number: input.number,
          roomTypeId: input.roomTypeId,
          floor: input.floor,
        },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_UPDATE",
          entityType: "Room",
          entityId: input.id,
          outcome: "SUCCESS",
          payload: {
            before: {
              number: current.number,
              roomTypeId: current.roomTypeId,
              floor: current.floor,
            },
            after: {
              number: input.number,
              roomTypeId: input.roomTypeId,
              floor: input.floor,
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

    invalidateRoomsPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const fieldErrors = mapP2002ToRoomFieldErrors(err);
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, fieldErrors };
      }
    }
    console.error("[room:update] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.room.unknown",
    };
  }
}

// =========================================================================
// deleteRoomAction
// =========================================================================

/**
 * Результат delete-экшена. Не использует `useFormState`: вызов идёт
 * напрямую из таблицы (button → action). Возвращает дискриминированный
 * union по `ok`.
 */
export type DeleteRoomResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly formError: RoomErrorKey };

/**
 * Soft-delete Room (Req 3.11, Req 23.x).
 *
 * Шаги внутри одной транзакции:
 *   1. найти Room в своём тенанте, ещё не удалён;
 *   2. подсчитать active Reservation на этот Room со статусом IN
 *      (`BOOKED`, `CHECKED_IN`). Если ≥1 — отказ
 *      `referencedByReservation` (Req 3.11);
 *   3. поставить `deletedAt = now()`;
 *   4. записать AuditLog `ROOM_DELETE` (SUCCESS/FAILURE).
 *
 * Транзакция нужна, чтобы между шагом 2 (count) и шагом 3 (update)
 * никто не успел добавить Reservation на этот Room. Под уровнем
 * изоляции `READ COMMITTED` (дефолт Postgres) этого недостаточно для
 * строгой защиты от гонки — параллельная вставка Reservation на этот
 * roomId с активным статусом теоретически могла бы пройти ровно после
 * нашего `count` и до нашего `update`. На уровне приложения мы
 * принимаем этот риск как минорный (HOTEL_OWNER редко удаляет Room
 * параллельно с RECEPTIONIST'ом, создающим бронь). Defense-in-depth:
 * `availabilityForRoomType` (task 8.3) проверяет `deletedAt IS NULL`,
 * и `Booking_Grid` (task 4.6) фильтрует soft-deleted Room — поэтому,
 * даже если гонка случилась, удалённый Room перестанет участвовать в
 * новых availability-запросах.
 *
 * Идентичная стратегия применена в `deleteRoomTypeAction` (task 3.1).
 */
export async function deleteRoomAction(
  roomId: string,
): Promise<DeleteRoomResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER")();

  // Базовая проверка формата id. RLS отрежет чужой тенант, но мы хотим
  // вернуть `notFound` без обращения к БД на явно невалидный аргумент.
  if (typeof roomId !== "string" || roomId.length === 0) {
    return { ok: false, formError: "errors.room.notFound" };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.room.findFirst({
        where: { id: roomId, tenantId: tenant.id, deletedAt: null },
        select: { id: true, number: true },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.room.notFound" as const,
        };
      }

      // Req 3.11: блок delete по активным Reservation. Считаем только
      // BOOKED/CHECKED_IN (см. комментарий к константе выше).
      const referencingReservations = await tx.reservation.count({
        where: {
          tenantId: tenant.id,
          roomId,
          status: {
            in: [...ACTIVE_RESERVATION_STATUSES_FOR_DELETE_BLOCK],
          },
        },
      });
      if (referencingReservations > 0) {
        // Req 3.11: операция отклоняется, состояние не изменяется.
        // AuditLog с outcome=FAILURE: попытки удаления оставляют след
        // в журнале (Req 13.3, 13.4) — это полезно для расследований.
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            userId: session.userId,
            eventType: "ROOM_DELETE",
            entityType: "Room",
            entityId: roomId,
            outcome: "FAILURE",
            payload: {
              reason: "referenced_by_reservation",
              activeReservationCount: referencingReservations,
              activeStatuses: [...ACTIVE_RESERVATION_STATUSES_FOR_DELETE_BLOCK],
              number: current.number,
            },
          },
        });
        return {
          ok: false as const,
          formError: "errors.room.referencedByReservation" as const,
        };
      }

      await tx.room.update({
        where: { id: roomId },
        data: { deletedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "ROOM_DELETE",
          entityType: "Room",
          entityId: roomId,
          outcome: "SUCCESS",
          payload: { number: current.number },
        },
      });

      return { ok: true as const, id: roomId };
    });

    if (!result.ok) {
      return { ok: false, formError: result.formError };
    }

    invalidateRoomsPage(tenant.slug);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[room:delete] failed", err);
    return { ok: false, formError: "errors.room.unknown" };
  }
}
