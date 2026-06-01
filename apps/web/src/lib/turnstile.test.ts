import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isTurnstileEnabled,
  turnstileSiteKey,
  verifyTurnstile,
} from "./turnstile-core";

/**
 * Тесты серверной верификации Turnstile (task 8.8, Req 17.32, 17.33).
 */

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isTurnstileEnabled", () => {
  it("выключен без секрета", () => {
    expect(isTurnstileEnabled({} as never)).toBe(false);
  });
  it("включён при заданном секрете", () => {
    expect(isTurnstileEnabled({ TURNSTILE_SECRET_KEY: "x" } as never)).toBe(
      true,
    );
  });
});

describe("turnstileSiteKey", () => {
  it("возвращает публичный ключ или null", () => {
    expect(turnstileSiteKey({} as never)).toBeNull();
    expect(
      turnstileSiteKey({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" } as never),
    ).toBe("site");
  });
});

describe("verifyTurnstile (Req 17.32, 17.33)", () => {
  it("пропускает (skipped) без сконфигурированного секрета", async () => {
    const r = await verifyTurnstile("any", null, {} as never);
    expect(r).toEqual({ ok: true, skipped: true });
  });

  it("отклоняет отсутствующий токен, когда защита включена", async () => {
    const r = await verifyTurnstile("", null, {
      TURNSTILE_SECRET_KEY: "secret",
    } as never);
    expect(r).toEqual({ ok: false, reason: "missing_token" });
  });

  it("успех при success=true от Cloudflare", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    const r = await verifyTurnstile("token", "1.2.3.4", {
      TURNSTILE_SECRET_KEY: "secret",
    } as never);
    expect(r).toEqual({ ok: true });
  });

  it("отказ при success=false", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ success: false }), { status: 200 }),
    );
    const r = await verifyTurnstile("token", null, {
      TURNSTILE_SECRET_KEY: "secret",
    } as never);
    expect(r).toEqual({ ok: false, reason: "verification_failed" });
  });

  it("fail-closed при сетевой ошибке", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network"));
    const r = await verifyTurnstile("token", null, {
      TURNSTILE_SECRET_KEY: "secret",
    } as never);
    expect(r).toEqual({ ok: false, reason: "error" });
  });
});
