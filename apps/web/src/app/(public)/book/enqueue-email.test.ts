import { describe, expect, it, vi } from "vitest";

import { enqueueEmail } from "@hotel-pms/db";

/**
 * Тесты transactional outbox helper `enqueueEmail` (task 10.1, Req 19.2,
 * 19.3, 19.6).
 *
 * Helper привязан к Prisma `tx`, но не делает ничего, кроме
 * `tx.emailOutbox.create({ data, select })`. Поэтому тестируем его с
 * мок-клиентом: проверяем, что данные маппятся корректно (status
 * PENDING, дефолты relatedEntityId/testMode) и что возвращается id.
 */

interface OutboxCreateArg {
  data: {
    tenantId: string;
    type: string;
    recipientEmail: string;
    language: string;
    relatedEntityId: string | null;
    status: string;
    testMode: boolean;
    payload: unknown;
  };
  select: { id: true };
}

function mockTx(createdId = "outbox-1") {
  const create = vi.fn(async (_arg: OutboxCreateArg) => ({ id: createdId }));
  return {
    tx: { emailOutbox: { create } } as never,
    create,
  };
}

describe("enqueueEmail", () => {
  it("создаёт запись PENDING и возвращает id", async () => {
    const { tx, create } = mockTx("e-42");
    const id = await enqueueEmail(tx, {
      tenantId: "11111111-1111-1111-1111-111111111111",
      type: "STAFF_INVITATION",
      recipientEmail: "user@example.kz",
      language: "ru",
      relatedEntityId: "inv-1",
      payload: { invitePath: "/x/invite/abc" },
    });

    expect(id).toBe("e-42");
    expect(create).toHaveBeenCalledTimes(1);
    const arg = create.mock.calls[0][0];
    expect(arg.select).toEqual({ id: true });
    expect(arg.data).toMatchObject({
      tenantId: "11111111-1111-1111-1111-111111111111",
      type: "STAFF_INVITATION",
      recipientEmail: "user@example.kz",
      language: "ru",
      relatedEntityId: "inv-1",
      status: "PENDING",
      testMode: false,
    });
  });

  it("дефолты: relatedEntityId=null, testMode=false", async () => {
    const { tx, create } = mockTx();
    await enqueueEmail(tx, {
      tenantId: "t",
      type: "BOOKING_CONFIRMATION",
      recipientEmail: "g@h.kz",
      language: "en",
      payload: { reservationId: "r1" },
    });
    const arg = create.mock.calls[0][0];
    expect(arg.data.relatedEntityId).toBeNull();
    expect(arg.data.testMode).toBe(false);
  });

  it("пробрасывает testMode=true", async () => {
    const { tx, create } = mockTx();
    await enqueueEmail(tx, {
      tenantId: "t",
      type: "BOOKING_CONFIRMATION",
      recipientEmail: "g@h.kz",
      language: "kk",
      payload: {},
      testMode: true,
    });
    expect(create.mock.calls[0][0].data.testMode).toBe(true);
  });
});
