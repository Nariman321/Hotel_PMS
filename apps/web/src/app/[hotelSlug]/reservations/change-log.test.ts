/**
 * Hotel PMS — unit-тесты helper'а ReservationChangeLog (task 4.5,
 * Req 5.12).
 *
 * Проверяем, что `recordReservationChange` пишет ровно одну запись в
 * переданную транзакцию с корректными полями, поддерживает системные
 * события (userId=null) и дефолтит пустой payload. Реальная транзакция
 * (Prisma) не нужна — мокаем `tx.reservationChangeLog.create`.
 *
 * Validates: Requirement 5.12
 */

import { describe, expect, it, vi } from "vitest";

import type { TenantPrismaTransaction } from "@hotel-pms/db";

import { recordReservationChange } from "./change-log";

function makeTx(): {
  tx: TenantPrismaTransaction;
  create: ReturnType<typeof vi.fn>;
} {
  const create = vi.fn().mockResolvedValue({ id: "log-1" });
  const tx = {
    reservationChangeLog: { create },
  } as unknown as TenantPrismaTransaction;
  return { tx, create };
}

const TENANT = "11111111-1111-4111-8111-111111111111";
const RES = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

describe("recordReservationChange — Req 5.12", () => {
  it("writes exactly one row with the given fields", async () => {
    const { tx, create } = makeTx();
    await recordReservationChange(tx, {
      tenantId: TENANT,
      reservationId: RES,
      userId: USER,
      changeType: "CREATE",
      payload: { roomId: "r1" },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        tenantId: TENANT,
        reservationId: RES,
        userId: USER,
        changeType: "CREATE",
        payload: { roomId: "r1" },
      },
    });
  });

  it("supports system events with userId=null", async () => {
    const { tx, create } = makeTx();
    await recordReservationChange(tx, {
      tenantId: TENANT,
      reservationId: RES,
      userId: null,
      changeType: "EXPIRE",
    });
    const arg = create.mock.calls[0]![0] as {
      data: { userId: unknown; payload: unknown };
    };
    expect(arg.data.userId).toBeNull();
    // payload по умолчанию — пустой объект.
    expect(arg.data.payload).toEqual({});
  });

  it.each([
    "CREATE",
    "UPDATE_DATES",
    "UPDATE_ROOM",
    "UPDATE_GUEST",
    "UPDATE_NOTES",
    "CANCEL",
    "CHECK_IN",
    "CHECK_OUT",
    "MARK_NO_SHOW",
    "CONFIRM",
    "EXPIRE",
    "REOPEN_FOLIO",
    "ADD_CHARGE",
    "REVERSE_CHARGE",
    "REVERSE_PAYMENT",
  ] as const)("accepts change type %s", async (changeType) => {
    const { tx, create } = makeTx();
    await recordReservationChange(tx, {
      tenantId: TENANT,
      reservationId: RES,
      userId: USER,
      changeType,
    });
    const arg = create.mock.calls[0]![0] as { data: { changeType: string } };
    expect(arg.data.changeType).toBe(changeType);
  });
});
