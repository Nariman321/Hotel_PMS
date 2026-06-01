/**
 * Hotel PMS — AuditLog helper и каталог событий (tasks 13.1, 13.2, 13.3,
 * Req 13.1, 13.2, 13.3, 13.4).
 *
 * `writeAudit(tx, event)` пишет одну запись `AuditLog` через ПЕРЕДАННЫЙ
 * транзакционный клиент — то есть в той же транзакции, что и бизнес-
 * операция (Req 13.3). Это единая точка записи аудита: поля и тип события
 * валидируются по `AuditEventType`, что исключает опечатки в строках
 * eventType, разбросанных по коду.
 *
 * `AuditLog` — append-only (trigger `audit_log_immutable`, Req 13.7) и
 * tenant-scoped (RLS), кроме событий с `tenantId === null` (например,
 * `TENANT_CREATE` до создания тенанта, Req 13.2). Для tenant-scoped
 * событий `tx` должен идти из `withTenant(...)`.
 */

import type { Prisma } from "@prisma/client";

/**
 * Закрытый каталог типов событий аудита (Req 13.1 + расширения task 13.2).
 * Хранится строкой в `AuditLog.eventType` (VarChar(80)).
 */
export const AUDIT_EVENT_TYPES = [
  // Аутентификация / пользователи (Req 13.1).
  "LOGIN_SUCCESS",
  "LOGIN_FAILURE",
  "LOGOUT",
  "PASSWORD_CHANGE",
  "USER_ROLE_CHANGE",
  "USER_CREATE",
  // Тенант / подписка (Req 13.1).
  "TENANT_CREATE",
  "TENANT_UPDATE",
  "SUBSCRIPTION_PLAN_CHANGE",
  "BOOKING_ENGINE_TOGGLE",
  "SETUP_PROGRESS_UPDATE",
  // Reservation lifecycle (Req 13.1).
  "RESERVATION_CREATE",
  "RESERVATION_UPDATE",
  "RESERVATION_CANCEL",
  "CHECK_IN",
  "CHECK_OUT",
  "MARK_NO_SHOW",
  "RESERVATION_CONFIRM",
  "EXPIRE",
  // Folio / деньги (Req 13.1, task 13.2).
  "REOPEN_FOLIO",
  "CLOSE_FOLIO",
  "ADD_CHARGE",
  "REGISTER_PAYMENT",
  "REVERSE_CHARGE",
  "REVERSE_PAYMENT",
  // Домен CRUD.
  "ROOM_TYPE_CREATE",
  "ROOM_TYPE_UPDATE",
  "ROOM_TYPE_DELETE",
  "ROOM_CREATE",
  "ROOM_UPDATE",
  "ROOM_DELETE",
  "RATE_PLAN_CREATE",
  "RATE_PLAN_UPDATE",
  "RATE_PLAN_DELETE",
  "HOUSEKEEPING_STATUS_CHANGE",
  // Приглашения (Req 19).
  "INVITATION_CREATE",
  "INVITATION_ACCEPT",
  "INVITATION_REVOKE",
  // Email (Req 19.26, 19.27, task 13.2).
  "EMAIL_SENT",
  "EMAIL_FAILED",
  // PII (Req 21, task 13.2).
  "PII_EXPORT",
  "PII_ANONYMIZE",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

const AUDIT_EVENT_SET: ReadonlySet<string> = new Set(AUDIT_EVENT_TYPES);

/** Type guard для строкового eventType. */
export function isAuditEventType(value: string): value is AuditEventType {
  return AUDIT_EVENT_SET.has(value);
}

/** Исход операции (соответствует enum `AuditOutcome`). */
export type AuditOutcomeValue = "SUCCESS" | "FAILURE";

/** Вход `writeAudit`. */
export interface AuditEvent {
  /** UUID тенанта или `null` для глобальных/пред-тенантных событий. */
  readonly tenantId: string | null;
  /** UUID пользователя или строка `SYSTEM` для системных событий. */
  readonly userId: string | null;
  readonly eventType: AuditEventType;
  readonly entityType?: string | null;
  readonly entityId?: string | null;
  readonly ip?: string | null;
  readonly outcome: AuditOutcomeValue;
  readonly payload?: Prisma.InputJsonValue;
}

/** Минимальный транзакционный клиент с `auditLog.create`. */
type AuditCreateClient = {
  auditLog: {
    create: (args: {
      data: Prisma.AuditLogUncheckedCreateInput;
    }) => Promise<unknown>;
  };
};

/**
 * Пишет запись `AuditLog` в рамках переданной транзакции (Req 13.2, 13.3).
 * Поля: tenantId, userId|SYSTEM, eventType, entityType/Id, ip, outcome,
 * payload, occurredAt (БД ставит `now()` в UTC, Req 13.2).
 */
export async function writeAudit(
  tx: AuditCreateClient,
  event: AuditEvent,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      tenantId: event.tenantId,
      userId: event.userId ?? "SYSTEM",
      eventType: event.eventType,
      entityType: event.entityType ?? null,
      entityId: event.entityId ?? null,
      ip: event.ip ?? null,
      outcome: event.outcome,
      payload: event.payload ?? {},
    },
  });
}
