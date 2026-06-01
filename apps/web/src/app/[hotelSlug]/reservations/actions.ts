"use server";

import { revalidatePath } from "next/cache";

import { Prisma, withTenant } from "@hotel-pms/db";

import { withIdempotency } from "@/lib/idempotency";
import { withLatency } from "@/lib/observability";
import { requireRole } from "@/lib/require-role";
import { resolveTenant } from "@/lib/tenant";

import { isReservationOverlapError } from "./overlap";
import { recordReservationChange } from "./change-log";
import { calculatePricing, type PricingRatePlan } from "./pricing";
import {
  createReservationSchema,
  fieldErrorsFromZod,
  isoDateToUtcDate,
  shapeReservationInput,
  updateReservationNotesSchema,
  updateReservationSchema,
  type RawReservationInput,
  type ReservationErrorKey,
  type ReservationFieldErrors,
} from "./validation";

/**
 * Hotel PMS — Server Action `createReservation` (task 4.1).
 *
 * Покрываемые требования:
 *   - Req 5.1   — атрибуты Reservation (room, guest, даты, guestsCount,
 *                 status, totalAmount, folio, notes).
 *   - Req 5.2   — успешное создание ролью RECEPTIONIST/HOTEL_OWNER на
 *                 стойке → status `BOOKED`, генерируется reservation_id,
 *                 создаётся связанный Folio (в той же транзакции).
 *   - Req 5.3   — Stay_Date semantics `[checkInDate, checkOutDate)`.
 *   - Req 5.4   — отказ при пересечении с BOOKED/CHECKED_IN/PROVISIONAL
 *                 (через EXCLUDE constraint `reservation_no_overlap`,
 *                 SQLSTATE 23P01 → локализованная ошибка `overlap`;
 *                 формализация параллельных вставок — task 4.2).
 *   - Req 5.5   — checkOut строго больше checkIn (валидация в schema).
 *   - Req 5.6   — guestsCount 1..10 И ≤ baseCapacity Room_Type.
 *   - Req 5.7   — notes ≤1000 символов (валидация в schema).
 *   - Req 13.3, 13.4 — AuditLog `RESERVATION_CREATE` в той же транзакции.
 *   - Req 5.12  — ReservationChangeLog `CREATE` в той же транзакции
 *                 (полный набор типов — task 4.5).
 *
 * Идемпотентность. Принимаем опциональный `Idempotency-Key` (UUID v4):
 * повторный вызов с тем же ключом и той же нагрузкой возвращает первый
 * результат без повторного создания (`withIdempotency`, design.md §7.3).
 *
 * Ценообразование. Расчёт стоимости (Pricing_Service) и начисления
 * LODGING — задачи 6.1/6.5. Здесь Reservation создаётся с
 * `totalAmount = 0.00` и `needsManualPricing = true` (Req 8.7): пока
 * нет расчёта, бронь явно помечена как требующая ручной цены, Folio
 * открывается с нулевым балансом (Req 9.1, окончательно — task 6.4).
 *
 * Авторизация. `requireRole("HOTEL_OWNER","RECEPTIONIST")` ДО Prisma
 * (Req 5.2, 1.4, 2.11). HOUSEKEEPER не создаёт брони (Req 2.8).
 * Tenant-scope — `withTenant` (RLS).
 */

/** Дискриминированный результат `createReservation`. */
export type CreateReservationResult =
  | {
      readonly ok: false;
      readonly fieldErrors: ReservationFieldErrors;
      readonly formError?: ReservationErrorKey;
    }
  | { readonly ok: true; readonly id: string; readonly replayed: boolean };

/** Сериализуемый снимок успешного ответа для idempotency-хранилища. */
interface ReservationCreatedSnapshot {
  readonly id: string;
}

export interface CreateReservationOptions {
  /** UUID v4 из заголовка `Idempotency-Key` (опционально). */
  readonly idempotencyKey?: string;
}

export async function createReservation(
  input: RawReservationInput,
  options: CreateReservationOptions = {},
): Promise<CreateReservationResult> {
  return withLatency("create_reservation", () =>
    createReservationImpl(input, options),
  );
}

async function createReservationImpl(
  input: RawReservationInput,
  options: CreateReservationOptions = {},
): Promise<CreateReservationResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const parsed = createReservationSchema.safeParse(
    shapeReservationInput(input),
  );
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }
  const data = parsed.data;

  // Ядро создания: одна транзакция Reservation + Folio + ChangeLog +
  // AuditLog. Возвращает дискриминированный union, чтобы idempotency-
  // обёртка сохраняла ТОЛЬКО успешный снимок.
  const runCreate = async (): Promise<CreateReservationResult> => {
    try {
      const result = await withTenant(tenant.id, async (tx) => {
        // Room существует, активен, того же тенанта; берём baseCapacity
        // его Room_Type для проверки вместимости (Req 5.6).
        const room = await tx.room.findFirst({
          where: { id: data.roomId, tenantId: tenant.id, deletedAt: null },
          select: {
            id: true,
            roomTypeId: true,
            roomType: { select: { baseCapacity: true } },
          },
        });
        if (!room) {
          return {
            ok: false as const,
            fieldErrors: {
              roomId: "errors.reservation.roomNotFound",
            } as ReservationFieldErrors,
          };
        }

        // Req 5.6: guestsCount не больше базовой вместимости Room_Type.
        if (data.guestsCount > room.roomType.baseCapacity) {
          return {
            ok: false as const,
            fieldErrors: {
              guestsCount: "errors.reservation.guestsExceedCapacity",
            } as ReservationFieldErrors,
          };
        }

        // Guest существует, того же тенанта, не анонимизирован.
        const guest = await tx.guest.findFirst({
          where: {
            id: data.guestId,
            tenantId: tenant.id,
            isAnonymized: false,
          },
          select: { id: true },
        });
        if (!guest) {
          return {
            ok: false as const,
            fieldErrors: {
              guestId: "errors.reservation.guestNotFound",
            } as ReservationFieldErrors,
          };
        }

        // Pricing_Service (task 6.1/6.5, Req 8.4–8.7): применимые
        // Rate_Plan для Room_Type брони в её диапазоне дат.
        const ratePlanRecords = await tx.ratePlan.findMany({
          where: {
            tenantId: tenant.id,
            roomTypeId: room.roomTypeId,
            deletedAt: null,
          },
          select: {
            id: true,
            roomTypeId: true,
            validFrom: true,
            validTo: true,
            pricePerNight: true,
            createdAt: true,
            deletedAt: true,
          },
        });
        const pricingPlans: PricingRatePlan[] = ratePlanRecords.map((p) => ({
          id: p.id,
          roomTypeId: p.roomTypeId,
          validFromIso: p.validFrom.toISOString().slice(0, 10),
          validToIso: p.validTo.toISOString().slice(0, 10),
          pricePerNight: p.pricePerNight,
          createdAt: p.createdAt,
          deletedAt: p.deletedAt,
        }));
        const pricing = calculatePricing({
          roomTypeId: room.roomTypeId,
          checkInIso: data.checkInDate,
          checkOutIso: data.checkOutDate,
          ratePlans: pricingPlans,
        });

        // INSERT Reservation. Пересечение по датам отлавливает EXCLUDE
        // constraint `reservation_no_overlap` (Req 5.4) → 23P01.
        const reservation = await tx.reservation.create({
          data: {
            tenantId: tenant.id,
            roomId: data.roomId,
            guestId: data.guestId,
            checkInDate: isoDateToUtcDate(data.checkInDate),
            checkOutDate: isoDateToUtcDate(data.checkOutDate),
            guestsCount: data.guestsCount,
            status: "BOOKED", // Req 5.2 (PROVISIONAL — только Booking_Engine)
            bookingSource: "FRONT_DESK",
            // Req 8.4–8.7: итог из Pricing_Service; needsManualPricing,
            // если хотя бы на одну Stay_Date нет применимого Rate_Plan.
            totalAmount: pricing.total,
            needsManualPricing: pricing.needsManualPricing,
            notes: data.notes ?? null,
          },
          select: { id: true },
        });

        // Связанный Folio (Req 5.2, 9.1), state=OPEN, баланс 0.
        const folio = await tx.folio.create({
          data: {
            tenantId: tenant.id,
            reservationId: reservation.id,
            state: "OPEN",
          },
          select: { id: true },
        });

        // Req 9.2: начисление LODGING за каждую Stay_Date (если цена
        // рассчитана). При needsManualPricing начислений нет до ручной
        // цены (Req 8.7).
        if (pricing.lodgingCharges.length > 0) {
          await tx.charge.createMany({
            data: pricing.lodgingCharges.map((c) => ({
              tenantId: tenant.id,
              folioId: folio.id,
              category: "LODGING" as const,
              title: "Проживание",
              amount: c.amount,
              occurredAt: isoDateToUtcDate(c.stayDateIso),
              createdBy: null, // SYSTEM (авто-LODGING)
            })),
          });
        }

        // ReservationChangeLog CREATE (Req 5.12) — в той же транзакции
        // через централизованный helper (task 4.5).
        await recordReservationChange(tx, {
          tenantId: tenant.id,
          reservationId: reservation.id,
          userId: session.userId,
          changeType: "CREATE",
          payload: {
            roomId: data.roomId,
            guestId: data.guestId,
            checkInDate: data.checkInDate,
            checkOutDate: data.checkOutDate,
            guestsCount: data.guestsCount,
            status: "BOOKED",
            bookingSource: "FRONT_DESK",
          },
        });

        // AuditLog (Req 13.3, 13.4) — в той же транзакции.
        await tx.auditLog.create({
          data: {
            tenantId: tenant.id,
            userId: session.userId,
            eventType: "RESERVATION_CREATE",
            entityType: "Reservation",
            entityId: reservation.id,
            outcome: "SUCCESS",
            payload: {
              roomId: data.roomId,
              guestId: data.guestId,
              checkInDate: data.checkInDate,
              checkOutDate: data.checkOutDate,
              guestsCount: data.guestsCount,
            },
          },
        });

        return { ok: true as const, id: reservation.id };
      });

      if (!result.ok) {
        return { ok: false, fieldErrors: result.fieldErrors };
      }

      revalidatePath(`/${tenant.slug}/reservations`);
      return { ok: true, id: result.id, replayed: false };
    } catch (err) {
      if (isReservationOverlapError(err)) {
        // Req 5.4: локализованная ошибка пересечения, состояние не
        // изменилось (транзакция откатилась).
        return {
          ok: false,
          fieldErrors: {},
          formError: "errors.reservation.overlap",
        };
      }
      console.error("[reservation:create] failed", err);
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.reservation.unknown",
      };
    }
  };

  // Без Idempotency-Key — выполняем напрямую.
  if (!options.idempotencyKey) {
    return runCreate();
  }

  // С Idempotency-Key — повтор с тем же ключом/нагрузкой возвращает
  // первый результат. Сохраняем в хранилище ТОЛЬКО успешный снимок;
  // ошибки валидации/пересечения не кэшируем (их можно переотправить).
  let captured: CreateReservationResult | null = null;
  const outcome = await withIdempotency<ReservationCreatedSnapshot | null>(
    {
      key: options.idempotencyKey,
      scope: "reservation:create",
      tenantId: tenant.id,
      request: {
        roomId: input.roomId,
        guestId: input.guestId,
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
        guestsCount: input.guestsCount,
        notes: input.notes,
      },
    },
    async () => {
      captured = await runCreate();
      return captured.ok ? { id: captured.id } : null;
    },
  );

  if (outcome.conflict) {
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.unknown",
    };
  }

  // Реплей успешного создания: вернуть сохранённый id с флагом replayed.
  if (outcome.replayed) {
    if (outcome.value && outcome.value.id) {
      return { ok: true, id: outcome.value.id, replayed: true };
    }
    // Сохранён «неуспех» быть не может (мы возвращаем null и не кэшируем
    // ошибки), но на всякий случай отдаём unknown.
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.unknown",
    };
  }

  // Первый вызов: вернуть фактический результат `runCreate` (включая
  // ошибки валидации, которые мы намеренно НЕ сохранили в хранилище).
  return captured ?? runCreate();
}

// =========================================================================
// updateReservation (task 4.3)
// =========================================================================

/**
 * Статусы, в которых Reservation НЕЛЬЗЯ менять (кроме notes) — Req 5.11.
 * Терминальные статусы: бронь завершена (выселена) или отменена.
 */
const LOCKED_STATUSES_FOR_EDIT = ["CHECKED_OUT", "CANCELLED"] as const;

/** Дискриминированный результат update-операций. */
export type UpdateReservationResult =
  | {
      readonly ok: false;
      readonly fieldErrors: ReservationFieldErrors;
      readonly formError?: ReservationErrorKey;
    }
  | { readonly ok: true; readonly id: string };

/**
 * Server Action `updateReservation` (task 4.3, Req 5.8, 5.9, 5.11).
 *
 * Меняет даты, Room, число гостей и примечания существующего
 * Reservation. Повторно применяет проверку пересечений (Req 5.8): EXCLUDE
 * constraint `reservation_no_overlap` исключает САМУ обновляемую строку
 * автоматически (UPDATE не конфликтует со своим прежним диапазоном),
 * поэтому отдельный self-exclude не нужен; нарушение с ДРУГОЙ бронью →
 * 23P01 → локализованная `overlap` (Req 5.9).
 *
 * Блокировка терминальных статусов (Req 5.11): если Reservation в
 * `CHECKED_OUT`/`CANCELLED`, любое изменение, кроме notes, отклоняется.
 * Изменение только примечаний для таких броней — отдельный экшен
 * `updateReservationNotes` ниже.
 *
 * ChangeLog (Req 5.12): пишем по одному событию на изменённую грань —
 * `UPDATE_ROOM` если сменился Room, `UPDATE_DATES` если сменились даты,
 * `UPDATE_NOTES` если сменились примечания. Это даёт точную историю
 * (task 4.5 закрепляет полный набор типов). AuditLog `RESERVATION_UPDATE`
 * — в той же транзакции (Req 13.3, 13.4).
 */
export async function updateReservation(
  input: RawReservationInput & { id?: unknown },
): Promise<UpdateReservationResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const shaped = shapeReservationInput(input);
  const parsed = updateReservationSchema.safeParse({
    ...shaped,
    id: typeof input.id === "string" ? input.id : undefined,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZod(parsed.error);
    if (Object.keys(fieldErrors).length === 0) {
      return {
        ok: false,
        fieldErrors,
        formError: "errors.reservation.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }
  const data = parsed.data;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id: data.id, tenantId: tenant.id },
        select: {
          id: true,
          roomId: true,
          guestId: true,
          checkInDate: true,
          checkOutDate: true,
          guestsCount: true,
          notes: true,
          status: true,
        },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.reservation.notFound" as const,
        };
      }

      // Req 5.11: терминальные статусы нельзя править (кроме notes —
      // см. updateReservationNotes). Любое изменение дат/Room/гостей
      // отклоняется.
      if (
        (LOCKED_STATUSES_FOR_EDIT as readonly string[]).includes(current.status)
      ) {
        return {
          ok: false as const,
          formError: "errors.reservation.editLocked" as const,
        };
      }

      // Room существует, активен, того же тенанта; capacity Room_Type
      // для проверки числа гостей (Req 5.6 при изменении).
      const room = await tx.room.findFirst({
        where: { id: data.roomId, tenantId: tenant.id, deletedAt: null },
        select: { id: true, roomType: { select: { baseCapacity: true } } },
      });
      if (!room) {
        return {
          ok: false as const,
          fieldErrors: {
            roomId: "errors.reservation.roomNotFound",
          } as ReservationFieldErrors,
        };
      }
      if (data.guestsCount > room.roomType.baseCapacity) {
        return {
          ok: false as const,
          fieldErrors: {
            guestsCount: "errors.reservation.guestsExceedCapacity",
          } as ReservationFieldErrors,
        };
      }

      const newCheckIn = isoDateToUtcDate(data.checkInDate);
      const newCheckOut = isoDateToUtcDate(data.checkOutDate);

      await tx.reservation.update({
        where: { id: data.id },
        data: {
          roomId: data.roomId,
          checkInDate: newCheckIn,
          checkOutDate: newCheckOut,
          guestsCount: data.guestsCount,
          notes: data.notes ?? null,
        },
      });

      // ChangeLog по гранями изменения (Req 5.12).
      const prevCheckIn = current.checkInDate.toISOString().slice(0, 10);
      const prevCheckOut = current.checkOutDate.toISOString().slice(0, 10);
      const roomChanged = current.roomId !== data.roomId;
      const datesChanged =
        prevCheckIn !== data.checkInDate || prevCheckOut !== data.checkOutDate;
      const notesChanged = (current.notes ?? null) !== (data.notes ?? null);

      const changeRows: Array<{
        changeType: "UPDATE_ROOM" | "UPDATE_DATES" | "UPDATE_NOTES";
        payload: Prisma.InputJsonValue;
      }> = [];
      if (roomChanged) {
        changeRows.push({
          changeType: "UPDATE_ROOM",
          payload: { before: current.roomId, after: data.roomId },
        });
      }
      if (datesChanged) {
        changeRows.push({
          changeType: "UPDATE_DATES",
          payload: {
            before: { checkInDate: prevCheckIn, checkOutDate: prevCheckOut },
            after: {
              checkInDate: data.checkInDate,
              checkOutDate: data.checkOutDate,
            },
          },
        });
      }
      if (notesChanged) {
        changeRows.push({
          changeType: "UPDATE_NOTES",
          payload: { changed: true },
        });
      }
      for (const row of changeRows) {
        await recordReservationChange(tx, {
          tenantId: tenant.id,
          reservationId: data.id,
          userId: session.userId,
          changeType: row.changeType,
          payload: row.payload,
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_UPDATE",
          entityType: "Reservation",
          entityId: data.id,
          outcome: "SUCCESS",
          payload: {
            before: {
              roomId: current.roomId,
              checkInDate: prevCheckIn,
              checkOutDate: prevCheckOut,
              guestsCount: current.guestsCount,
            },
            after: {
              roomId: data.roomId,
              checkInDate: data.checkInDate,
              checkOutDate: data.checkOutDate,
              guestsCount: data.guestsCount,
            },
          },
        },
      });

      return { ok: true as const, id: data.id };
    });

    if (!result.ok) {
      if ("fieldErrors" in result && result.fieldErrors) {
        return { ok: false, fieldErrors: result.fieldErrors };
      }
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    revalidatePath(`/${tenant.slug}/reservations`);
    return { ok: true, id: result.id };
  } catch (err) {
    if (isReservationOverlapError(err)) {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.reservation.overlap",
      };
    }
    console.error("[reservation:update] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.unknown",
    };
  }
}

// =========================================================================
// updateReservationNotes (task 4.3, Req 5.11)
// =========================================================================

/**
 * Server Action `updateReservationNotes`: меняет ТОЛЬКО примечания.
 * Разрешено в любом статусе, включая `CHECKED_OUT`/`CANCELLED` (Req 5.11
 * явно исключает поле примечаний из блокировки). Пишет ChangeLog
 * `UPDATE_NOTES` + AuditLog в той же транзакции.
 */
export async function updateReservationNotes(input: {
  id?: unknown;
  notes?: unknown;
}): Promise<UpdateReservationResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const parsed = updateReservationNotesSchema.safeParse({
    id: typeof input.id === "string" ? input.id : undefined,
    notes: input.notes,
  });
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFromZod(parsed.error);
    if (Object.keys(fieldErrors).length === 0) {
      return {
        ok: false,
        fieldErrors,
        formError: "errors.reservation.notFound",
      };
    }
    return { ok: false, fieldErrors };
  }
  const data = parsed.data;

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id: data.id, tenantId: tenant.id },
        select: { id: true, notes: true },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.reservation.notFound" as const,
        };
      }

      await tx.reservation.update({
        where: { id: data.id },
        data: { notes: data.notes ?? null },
      });

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId: data.id,
        userId: session.userId,
        changeType: "UPDATE_NOTES",
        payload: { changed: true },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_UPDATE",
          entityType: "Reservation",
          entityId: data.id,
          outcome: "SUCCESS",
          payload: { field: "notes" },
        },
      });

      return { ok: true as const, id: data.id };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    revalidatePath(`/${tenant.slug}/reservations`);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[reservation:updateNotes] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.unknown",
    };
  }
}

// =========================================================================
// cancelReservation (task 4.4, Req 5.10)
// =========================================================================

/**
 * Server Action `cancelReservation` (task 4.4, Req 5.10).
 *
 * Переводит Reservation в статус `CANCELLED`, сохраняя метку времени
 * отмены (`cancelledAt`) и идентификатор пользователя (`cancelledBy`).
 * Пишет ChangeLog `CANCEL` + AuditLog `RESERVATION_CANCEL` в той же
 * транзакции (Req 5.12, 13.3, 13.4).
 *
 * Идемпотентность по статусу: повторная отмена уже отменённой брони —
 * no-op success (статус уже CANCELLED, состояние не меняется). Отмена
 * `CHECKED_OUT` брони запрещена (терминальный успешный статус: бронь
 * завершена, отменять её бессмысленно) — возвращаем `editLocked`.
 * `CHECKED_IN` отменять можно (гость передумал/выселяется досрочно без
 * оплаты — бизнес-решение оставлено открытым; критерий 5.10 не
 * ограничивает исходный статус, поэтому не блокируем сверх необходимого,
 * кроме завершённого CHECKED_OUT).
 *
 * Авторизация: RECEPTIONIST/HOTEL_OWNER (стойка), ДО Prisma.
 */
export async function cancelReservation(
  reservationId: string,
): Promise<UpdateReservationResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  if (typeof reservationId !== "string" || reservationId.length === 0) {
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.notFound",
    };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id: reservationId, tenantId: tenant.id },
        select: { id: true, status: true },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.reservation.notFound" as const,
        };
      }

      // Уже отменено — идемпотентный success, состояние не меняем.
      if (current.status === "CANCELLED") {
        return { ok: true as const, id: reservationId };
      }

      // Завершённую (CHECKED_OUT) бронь отменять нельзя (Req 5.11
      // трактует CHECKED_OUT как терминальный; отмена тут не имеет
      // смысла и исказила бы финансовую историю Folio).
      if (current.status === "CHECKED_OUT") {
        return {
          ok: false as const,
          formError: "errors.reservation.editLocked" as const,
        };
      }

      await tx.reservation.update({
        where: { id: reservationId },
        data: {
          status: "CANCELLED",
          cancelledAt: new Date(),
          cancelledBy: session.userId,
        },
      });

      await recordReservationChange(tx, {
        tenantId: tenant.id,
        reservationId,
        userId: session.userId,
        changeType: "CANCEL",
        payload: { previousStatus: current.status },
      });

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_CANCEL",
          entityType: "Reservation",
          entityId: reservationId,
          outcome: "SUCCESS",
          payload: { previousStatus: current.status },
        },
      });

      return { ok: true as const, id: reservationId };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    revalidatePath(`/${tenant.slug}/reservations`);
    return { ok: true, id: result.id };
  } catch (err) {
    console.error("[reservation:cancel] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.unknown",
    };
  }
}

// =========================================================================
// moveReservation (task 4.8 — drag-and-drop в Booking_Grid)
// =========================================================================

/**
 * Server Action `moveReservation` (task 4.8, Req 4.7, 4.8).
 *
 * Перенос брони в Booking_Grid drag-and-drop'ом: меняет Room и/или
 * сдвигает диапазон дат, СОХРАНЯЯ гостя, число гостей и примечания.
 * Повторно проверяет пересечения (EXCLUDE constraint → 23P01 →
 * локализованная `overlap`, Req 4.8) и блокирует перенос терминальных
 * (CHECKED_OUT/CANCELLED) броней. При конфликте возвращает ошибку, не
 * меняя состояние — клиент откатывает блок в исходную позицию (Req 4.8).
 *
 * Принимает целевой Room и новые даты как ISO `YYYY-MM-DD`; число ночей
 * сохраняется клиентом (drag сдвигает блок целиком). Сервер — источник
 * правды: повторно валидирует даты и вместимость.
 */
export async function moveReservation(input: {
  id?: unknown;
  roomId?: unknown;
  checkInDate?: unknown;
  checkOutDate?: unknown;
}): Promise<UpdateReservationResult> {
  const tenant = await resolveTenant();
  const session = await requireRole("HOTEL_OWNER", "RECEPTIONIST")();

  const id = typeof input.id === "string" ? input.id : "";
  if (id.length === 0) {
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.notFound",
    };
  }

  try {
    const result = await withTenant(tenant.id, async (tx) => {
      const current = await tx.reservation.findFirst({
        where: { id, tenantId: tenant.id },
        select: {
          id: true,
          roomId: true,
          guestsCount: true,
          checkInDate: true,
          checkOutDate: true,
          status: true,
        },
      });
      if (!current) {
        return {
          ok: false as const,
          formError: "errors.reservation.notFound" as const,
        };
      }
      if (
        (LOCKED_STATUSES_FOR_EDIT as readonly string[]).includes(current.status)
      ) {
        return {
          ok: false as const,
          formError: "errors.reservation.editLocked" as const,
        };
      }

      // Валидируем целевые поля через update-схему, подставляя
      // неизменяемые поля из текущей брони (guestId не трогаем — он не
      // меняется при переносе, поэтому используем плейсхолдер из current
      // через прямую проверку дат/комнаты ниже).
      const parsed = updateReservationSchema.safeParse({
        id,
        roomId: input.roomId,
        guestId: "00000000-0000-4000-8000-000000000000", // не используется при переносе
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
        guestsCount: current.guestsCount,
        notes: undefined,
      });
      if (!parsed.success) {
        // Невалидные даты/Room при переносе — общий отказ (клиент
        // откатит блок). Точечные поля тут не показываем.
        return {
          ok: false as const,
          formError: "errors.reservation.unknown" as const,
        };
      }
      const data = parsed.data;

      const room = await tx.room.findFirst({
        where: { id: data.roomId, tenantId: tenant.id, deletedAt: null },
        select: { id: true, roomType: { select: { baseCapacity: true } } },
      });
      if (!room) {
        return {
          ok: false as const,
          formError: "errors.reservation.roomNotFound" as const,
        };
      }
      if (current.guestsCount > room.roomType.baseCapacity) {
        return {
          ok: false as const,
          formError: "errors.reservation.guestsExceedCapacity" as const,
        };
      }

      const prevCheckIn = current.checkInDate.toISOString().slice(0, 10);
      const prevCheckOut = current.checkOutDate.toISOString().slice(0, 10);

      await tx.reservation.update({
        where: { id },
        data: {
          roomId: data.roomId,
          checkInDate: isoDateToUtcDate(data.checkInDate),
          checkOutDate: isoDateToUtcDate(data.checkOutDate),
        },
      });

      const roomChanged = current.roomId !== data.roomId;
      const datesChanged =
        prevCheckIn !== data.checkInDate || prevCheckOut !== data.checkOutDate;
      if (roomChanged) {
        await recordReservationChange(tx, {
          tenantId: tenant.id,
          reservationId: id,
          userId: session.userId,
          changeType: "UPDATE_ROOM",
          payload: { before: current.roomId, after: data.roomId },
        });
      }
      if (datesChanged) {
        await recordReservationChange(tx, {
          tenantId: tenant.id,
          reservationId: id,
          userId: session.userId,
          changeType: "UPDATE_DATES",
          payload: {
            before: { checkInDate: prevCheckIn, checkOutDate: prevCheckOut },
            after: {
              checkInDate: data.checkInDate,
              checkOutDate: data.checkOutDate,
            },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          userId: session.userId,
          eventType: "RESERVATION_UPDATE",
          entityType: "Reservation",
          entityId: id,
          outcome: "SUCCESS",
          payload: {
            move: true,
            before: {
              roomId: current.roomId,
              checkInDate: prevCheckIn,
              checkOutDate: prevCheckOut,
            },
            after: {
              roomId: data.roomId,
              checkInDate: data.checkInDate,
              checkOutDate: data.checkOutDate,
            },
          },
        },
      });

      return { ok: true as const, id };
    });

    if (!result.ok) {
      return { ok: false, fieldErrors: {}, formError: result.formError };
    }

    revalidatePath(`/${tenant.slug}/grid`);
    return { ok: true, id: result.id };
  } catch (err) {
    if (isReservationOverlapError(err)) {
      return {
        ok: false,
        fieldErrors: {},
        formError: "errors.reservation.overlap",
      };
    }
    console.error("[reservation:move] failed", err);
    return {
      ok: false,
      fieldErrors: {},
      formError: "errors.reservation.unknown",
    };
  }
}
