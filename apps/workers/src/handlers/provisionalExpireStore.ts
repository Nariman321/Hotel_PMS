/**
 * Hotel PMS — Prisma-backed store для `provisional-expire` (task 14.2,
 * Req 17.31). Отделён от чистой оркестрации (`provisionalExpire.ts`),
 * которая тестируется без БД.
 *
 * Скан PROVISIONAL с истёкшим TTL — через глобальный `prisma` (worker —
 * системный процесс, видит все тенанты). Отмена каждой брони — через
 * `withTenant(tenantId, …)`, чтобы запись ChangeLog/AuditLog (tenant-
 * scoped, RLS) прошла под нужным tenant-контекстом. Перепроверка статуса
 * внутри транзакции защищает от гонки с подтверждением брони.
 */

import { prisma, withTenant, writeAudit } from "@hotel-pms/db";

import type { ExpireStore, ExpiringReservation } from "./provisionalExpire.js";

export function prismaExpireStore(): ExpireStore {
  return {
    async findExpired(nowMs) {
      const rows = await prisma.reservation.findMany({
        where: {
          status: "PROVISIONAL",
          provisionalUntil: { lt: new Date(nowMs) },
        },
        select: { id: true, tenantId: true },
        take: 500,
      });
      return rows.map((r) => ({ id: r.id, tenantId: r.tenantId }));
    },

    async cancelExpired(reservation: ExpiringReservation) {
      return withTenant(reservation.tenantId, async (tx) => {
        // Перепроверка под RLS: бронь всё ещё PROVISIONAL и истекла?
        const current = await tx.reservation.findFirst({
          where: {
            id: reservation.id,
            tenantId: reservation.tenantId,
            status: "PROVISIONAL",
          },
          select: { id: true, provisionalUntil: true },
        });
        if (!current) {
          return false;
        }
        if (
          current.provisionalUntil &&
          current.provisionalUntil.getTime() >= Date.now()
        ) {
          // Гонка: TTL продлили/подтвердили между сканом и апдейтом.
          return false;
        }

        await tx.reservation.update({
          where: { id: reservation.id },
          data: {
            status: "CANCELLED",
            cancelledAt: new Date(),
            provisionalUntil: null,
            confirmationTokenHash: null,
          },
        });

        await tx.reservationChangeLog.create({
          data: {
            tenantId: reservation.tenantId,
            reservationId: reservation.id,
            userId: null, // SYSTEM
            changeType: "EXPIRE",
            payload: { reason: "provisional_ttl_expired" },
          },
        });

        await writeAudit(tx, {
          tenantId: reservation.tenantId,
          userId: "SYSTEM",
          eventType: "EXPIRE",
          entityType: "Reservation",
          entityId: reservation.id,
          outcome: "SUCCESS",
          payload: { reason: "provisional_ttl_expired" },
        });

        return true;
      });
    },
  };
}
