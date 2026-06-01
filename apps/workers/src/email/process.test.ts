import { describe, expect, it, vi } from "vitest";

import { PlainTextRenderer } from "./renderer.js";
import {
  processEmailOutbox,
  type OutboxRecord,
  type OutboxStore,
} from "./process.js";
import type { EmailProvider } from "./provider.js";

/**
 * Тесты оркестрации обработки EmailOutbox (task 10.2, Req 19.4, 19.5).
 */

const renderer = new PlainTextRenderer();

function record(overrides: Partial<OutboxRecord> = {}): OutboxRecord {
  return {
    id: "ob-1",
    tenantId: "t-1",
    type: "BOOKING_CONFIRMATION",
    language: "ru",
    recipientEmail: "g@h.kz",
    status: "PENDING",
    attempts: 0,
    payload: { confirmPath: "/book/x/confirm/abc" },
    ...overrides,
  };
}

function makeStore(initial: OutboxRecord | null): {
  store: OutboxStore;
  markSent: ReturnType<typeof vi.fn>;
  markSkipped: ReturnType<typeof vi.fn>;
  bumpAttempts: ReturnType<typeof vi.fn>;
  markFailed: ReturnType<typeof vi.fn>;
} {
  const markSent = vi.fn(async () => undefined);
  const markSkipped = vi.fn(async () => undefined);
  const bumpAttempts = vi.fn(async () => undefined);
  const markFailed = vi.fn(async () => undefined);
  return {
    store: {
      load: async () => initial,
      markSent,
      markSkipped,
      bumpAttempts,
      markFailed,
    },
    markSent,
    markSkipped,
    bumpAttempts,
    markFailed,
  };
}

const okProvider: EmailProvider = {
  name: "test",
  send: vi.fn(async () => undefined),
};
function failing(msg = "boom"): EmailProvider {
  return {
    name: "test",
    send: vi.fn(async () => {
      throw new Error(msg);
    }),
  };
}

describe("processEmailOutbox", () => {
  it("успех → markSent, kind=sent", async () => {
    const { store, markSent } = makeStore(record());
    const r = await processEmailOutbox(store, okProvider, renderer, "ob-1");
    expect(r).toEqual({ kind: "sent" });
    expect(markSent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ob-1" }),
      1,
    );
  });

  it("отсутствующая запись → skipped", async () => {
    const { store } = makeStore(null);
    const r = await processEmailOutbox(store, okProvider, renderer, "ob-x");
    expect(r).toEqual({ kind: "skipped" });
  });

  it("уже SENT → skipped, не отправляет повторно", async () => {
    const send = vi.fn(async () => undefined);
    const { store } = makeStore(record({ status: "SENT" }));
    const r = await processEmailOutbox(
      store,
      { name: "test", send },
      renderer,
      "ob-1",
    );
    expect(r).toEqual({ kind: "skipped" });
    expect(send).not.toHaveBeenCalled();
  });

  it("ошибка с остатком попыток → retry + bumpAttempts", async () => {
    const { store, bumpAttempts } = makeStore(record({ attempts: 0 }));
    const r = await processEmailOutbox(store, failing(), renderer, "ob-1");
    expect(r).toMatchObject({ kind: "retry", delayMs: 60_000 });
    expect(bumpAttempts).toHaveBeenCalledWith("ob-1", 1, "boom");
  });

  it("ошибка на 6-й попытке → failed + markFailed (Req 19.5)", async () => {
    const rec = record({ attempts: 5 });
    const { store, markFailed } = makeStore(rec);
    const r = await processEmailOutbox(
      store,
      failing("down"),
      renderer,
      "ob-1",
    );
    expect(r).toEqual({ kind: "failed" });
    expect(markFailed).toHaveBeenCalledWith(rec, 6, "down");
  });

  it("не отправляет, если isSendable=false (Req 19.20)", async () => {
    const send = vi.fn(async () => undefined);
    const { store, markSkipped } = makeStore(
      record({ type: "STAFF_INVITATION", attempts: 0 }),
    );
    // Переопределяем isSendable → false (приглашение отозвано/принято).
    const storeWithGuard: OutboxStore = {
      ...store,
      isSendable: async () => false,
    };
    const r = await processEmailOutbox(
      storeWithGuard,
      { name: "test", send },
      renderer,
      "ob-1",
    );
    expect(r).toEqual({ kind: "skipped" });
    expect(send).not.toHaveBeenCalled();
    expect(markSkipped).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ob-1" }),
    );
  });

  it("FAILED без отправки при превышении лимита получателя (Req 19.24)", async () => {
    const send = vi.fn(async () => undefined);
    const rec = record({ type: "BOOKING_CONFIRMATION", attempts: 0 });
    const { store, markFailed } = makeStore(rec);
    const storeWithLimit: OutboxStore = {
      ...store,
      isOverRecipientLimit: async () => true,
    };
    const r = await processEmailOutbox(
      storeWithLimit,
      { name: "test", send },
      renderer,
      "ob-1",
    );
    expect(r).toEqual({ kind: "failed" });
    expect(send).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith(
      rec,
      0,
      "recipient_hourly_limit_exceeded",
    );
  });
});
