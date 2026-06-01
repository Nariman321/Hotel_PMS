import { describe, expect, it, vi } from "vitest";

import { dispatchOutboxItem } from "./dispatch.js";
import type { EmailMessage, EmailProvider } from "./provider.js";

/**
 * Тесты диспетча одной EmailOutbox-записи (task 10.2, Req 19.4, 19.5).
 */

const message: EmailMessage = {
  to: "g@h.kz",
  subject: "s",
  html: "<p>x</p>",
  text: "x",
};

function okProvider(): EmailProvider {
  return { name: "test", send: vi.fn(async () => undefined) };
}

function failingProvider(msg = "boom"): EmailProvider {
  return {
    name: "test",
    send: vi.fn(async () => {
      throw new Error(msg);
    }),
  };
}

describe("dispatchOutboxItem", () => {
  it("успех → SENT", async () => {
    const r = await dispatchOutboxItem(
      okProvider(),
      { id: "1", attempts: 0, recipientEmail: "g@h.kz" },
      message,
    );
    expect(r).toEqual({ status: "SENT" });
  });

  it("первая ошибка → RETRY с задержкой 1 мин и attempts=1", async () => {
    const r = await dispatchOutboxItem(
      failingProvider(),
      { id: "1", attempts: 0, recipientEmail: "g@h.kz" },
      message,
    );
    expect(r).toMatchObject({ status: "RETRY", delayMs: 60_000, attempts: 1 });
  });

  it("5-я неудача → RETRY 16 мин перед 6-й попыткой", async () => {
    const r = await dispatchOutboxItem(
      failingProvider(),
      { id: "1", attempts: 4, recipientEmail: "g@h.kz" },
      message,
    );
    expect(r).toMatchObject({ status: "RETRY", delayMs: 960_000, attempts: 5 });
  });

  it("6-я неудача → FAILED (Req 19.5)", async () => {
    const r = await dispatchOutboxItem(
      failingProvider("smtp down"),
      { id: "1", attempts: 5, recipientEmail: "g@h.kz" },
      message,
    );
    expect(r).toMatchObject({
      status: "FAILED",
      attempts: 6,
      error: "smtp down",
    });
  });
});
