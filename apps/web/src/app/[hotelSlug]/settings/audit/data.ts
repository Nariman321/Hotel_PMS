import "server-only";

import { prisma } from "@hotel-pms/db";

/**
 * Hotel PMS — чтение журнала аудита для UI (task 13.4, Req 13.5).
 *
 * Фильтры: интервал дат (≤365 дней), пользователь, тип события. Сортировка
 * по `occurredAt` DESC, пагинация по 50. `AuditLog` — tenant-scoped, но мы
 * читаем через глобальный `prisma` с явным `tenantId`-фильтром: таблица
 * append-only и читается владельцем своего тенанта (RBAC на уровне Server
 * Component через `requireRole`). Возвращаем только записи своего тенанта.
 */

export const AUDIT_PAGE_SIZE = 50;

export interface AuditFilter {
  readonly tenantId: string;
  readonly fromMs?: number;
  readonly toMs?: number;
  readonly userId?: string;
  readonly eventType?: string;
  readonly page: number;
}

export interface AuditRow {
  readonly id: string;
  readonly occurredAt: string;
  readonly userId: string | null;
  readonly eventType: string;
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly ip: string | null;
  readonly outcome: string;
}

export interface AuditPage {
  readonly rows: readonly AuditRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
}

export async function readAuditLog(filter: AuditFilter): Promise<AuditPage> {
  const where: {
    tenantId: string;
    occurredAt?: { gte?: Date; lte?: Date };
    userId?: string;
    eventType?: string;
  } = { tenantId: filter.tenantId };

  if (filter.fromMs !== undefined || filter.toMs !== undefined) {
    where.occurredAt = {};
    if (filter.fromMs !== undefined) {
      where.occurredAt.gte = new Date(filter.fromMs);
    }
    if (filter.toMs !== undefined) {
      where.occurredAt.lte = new Date(filter.toMs);
    }
  }
  if (filter.userId) {
    where.userId = filter.userId;
  }
  if (filter.eventType) {
    where.eventType = filter.eventType;
  }

  const page = Math.max(1, Math.floor(filter.page));
  const skip = (page - 1) * AUDIT_PAGE_SIZE;

  const [total, records] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { occurredAt: "desc" },
      skip,
      take: AUDIT_PAGE_SIZE,
      select: {
        id: true,
        occurredAt: true,
        userId: true,
        eventType: true,
        entityType: true,
        entityId: true,
        ip: true,
        outcome: true,
      },
    }),
  ]);

  return {
    rows: records.map((r) => ({
      id: r.id.toString(),
      occurredAt: r.occurredAt.toISOString(),
      userId: r.userId,
      eventType: r.eventType,
      entityType: r.entityType,
      entityId: r.entityId,
      ip: typeof r.ip === "string" ? r.ip : null,
      outcome: r.outcome,
    })),
    total,
    page,
    pageSize: AUDIT_PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)),
  };
}
