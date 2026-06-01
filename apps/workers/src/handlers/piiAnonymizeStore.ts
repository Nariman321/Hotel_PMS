/**
 * Hotel PMS — Prisma-backed store для `pii-anonymize` (task 14.3,
 * Req 21.10). Отделён от чистой оркестрации (`piiAnonymize.ts`).
 *
 * Кандидаты: не анонимизированные Guest, у которых НЕТ ни одной
 * Reservation с `checkedOutAt >= cutoff` (то есть последнее фактическое
 * выселение было раньше cutoff, либо выселений не было вовсе). Скан — через
 * глобальный `prisma` (системный процесс, все тенанты); анонимизация —
 * через `withTenant` + общий `anonymizeGuestInTx` + аудит `PII_ANONYMIZE`.
 */

import {
  anonymizeGuestInTx,
  prisma,
  withTenant,
  writeAudit,
} from "@hotel-pms/db";

import type { AnonymizationCandidate, AnonymizeStore } from "./piiAnonymize.js";

export function prismaAnonymizeStore(): AnonymizeStore {
  return {
    async findExpiredGuests(cutoffMs) {
      const cutoff = new Date(cutoffMs);
      // Не анонимизированные Guest без брони, выселенной позже cutoff.
      const rows = await prisma.guest.findMany({
        where: {
          isAnonymized: false,
          reservations: {
            none: { checkedOutAt: { gte: cutoff } },
          },
        },
        select: { id: true, tenantId: true },
        take: 500,
      });
      return rows.map((g) => ({ guestId: g.id, tenantId: g.tenantId }));
    },

    async anonymize(candidate: AnonymizationCandidate) {
      return withTenant(candidate.tenantId, async (tx) => {
        const result = await anonymizeGuestInTx(
          tx,
          candidate.tenantId,
          candidate.guestId,
        );
        if (!result.ok) {
          // already_anonymized / not_found — не считаем за обработку.
          return false;
        }
        await writeAudit(tx, {
          tenantId: candidate.tenantId,
          userId: "SYSTEM",
          eventType: "PII_ANONYMIZE",
          entityType: "Guest",
          entityId: candidate.guestId,
          outcome: "SUCCESS",
          payload: { reason: "retention_7y_expired" },
        });
        return true;
      });
    },
  };
}
