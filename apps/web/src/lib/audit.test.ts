import { describe, expect, it, vi } from "vitest";

import { AUDIT_EVENT_TYPES, isAuditEventType, writeAudit } from "@hotel-pms/db";

/**
 * Тесты каталога событий и helper'а аудита (tasks 13.1, 13.2, 13.3,
 * Req 13.1, 13.2, 13.3).
 */

describe("AUDIT_EVENT_TYPES (Req 13.1, task 13.2)", () => {
  it("содержит ключевые события Req 13.1", () => {
    for (const e of [
      "LOGIN_SUCCESS",
      "LOGIN_FAILURE",
      "LOGOUT",
      "RESERVATION_CREATE",
      "CHECK_IN",
      "CHECK_OUT",
      "REGISTER_PAYMENT",
      "REVERSE_PAYMENT",
    ]) {
      expect(AUDIT_EVENT_TYPES).toContain(e);
    }
  });

  it("содержит расширения task 13.2", () => {
    for (const e of [
      "EMAIL_SENT",
      "EMAIL_FAILED",
      "PII_EXPORT",
      "PII_ANONYMIZE",
      "REOPEN_FOLIO",
      "ADD_CHARGE",
      "REVERSE_CHARGE",
      "RESERVATION_CONFIRM",
      "EXPIRE",
    ]) {
      expect(AUDIT_EVENT_TYPES).toContain(e);
    }
  });

  it("уникальны", () => {
    expect(new Set(AUDIT_EVENT_TYPES).size).toBe(AUDIT_EVENT_TYPES.length);
  });
});

describe("isAuditEventType", () => {
  it("распознаёт валидные", () => {
    expect(isAuditEventType("CHECK_IN")).toBe(true);
  });
  it("отклоняет мусор", () => {
    expect(isAuditEventType("NOPE")).toBe(false);
  });
});

describe("writeAudit (Req 13.2, 13.3)", () => {
  it("пишет запись с дефолтами (userId=SYSTEM, payload={})", async () => {
    const create = vi.fn(
      async (_arg: { data: Record<string, unknown> }) => undefined,
    );
    const tx = { auditLog: { create } } as never;
    await writeAudit(tx, {
      tenantId: "t-1",
      userId: null,
      eventType: "EXPIRE",
      outcome: "SUCCESS",
    });
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0]![0].data;
    expect(data.userId).toBe("SYSTEM");
    expect(data.eventType).toBe("EXPIRE");
    expect(data.outcome).toBe("SUCCESS");
    expect(data.payload).toEqual({});
  });

  it("прокидывает userId/entity/ip", async () => {
    const create = vi.fn(
      async (_arg: { data: Record<string, unknown> }) => undefined,
    );
    const tx = { auditLog: { create } } as never;
    await writeAudit(tx, {
      tenantId: "t-1",
      userId: "u-1",
      eventType: "REGISTER_PAYMENT",
      entityType: "Payment",
      entityId: "p-1",
      ip: "1.2.3.4",
      outcome: "SUCCESS",
      payload: { amount: "100.00" },
    });
    const data = create.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      tenantId: "t-1",
      userId: "u-1",
      entityType: "Payment",
      entityId: "p-1",
      ip: "1.2.3.4",
    });
  });
});
