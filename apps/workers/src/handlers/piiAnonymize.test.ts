import { describe, expect, it, vi } from "vitest";

import {
  RETENTION_WINDOW_MS,
  runPiiAnonymize,
  type AnonymizationCandidate,
  type AnonymizeStore,
} from "./piiAnonymize.js";

/**
 * Тесты оркестрации pii-anonymize (task 14.3, Req 21.10).
 */

function store(
  candidates: AnonymizationCandidate[],
  anonImpl: (c: AnonymizationCandidate) => Promise<boolean>,
): {
  store: AnonymizeStore;
  findExpired: ReturnType<typeof vi.fn>;
  anon: ReturnType<typeof vi.fn>;
} {
  const findExpired = vi.fn(async () => candidates);
  const anon = vi.fn(anonImpl);
  return {
    store: { findExpiredGuests: findExpired, anonymize: anon },
    findExpired,
    anon,
  };
}

describe("runPiiAnonymize (Req 21.10)", () => {
  it("анонимизирует всех просроченных гостей", async () => {
    const candidates = [
      { guestId: "g1", tenantId: "t1" },
      { guestId: "g2", tenantId: "t2" },
    ];
    const { store: s, anon } = store(candidates, async () => true);
    const result = await runPiiAnonymize(s, Date.now());
    expect(result).toEqual({ scanned: 2, anonymized: 2 });
    expect(anon).toHaveBeenCalledTimes(2);
  });

  it("передаёт cutoff = now − 7 лет", async () => {
    const now = 10_000_000_000_000;
    const { store: s, findExpired } = store([], async () => true);
    await runPiiAnonymize(s, now);
    expect(findExpired).toHaveBeenCalledWith(now - RETENTION_WINDOW_MS);
  });

  it("не считает уже анонимизированных (anonymize → false)", async () => {
    const candidates = [
      { guestId: "g1", tenantId: "t1" },
      { guestId: "g2", tenantId: "t1" },
    ];
    const { store: s } = store(candidates, async (c) => c.guestId === "g1");
    const result = await runPiiAnonymize(s, Date.now());
    expect(result).toEqual({ scanned: 2, anonymized: 1 });
  });

  it("ошибка по одному не срывает остальных", async () => {
    const candidates = [
      { guestId: "bad", tenantId: "t1" },
      { guestId: "ok", tenantId: "t1" },
    ];
    const { store: s } = store(candidates, async (c) => {
      if (c.guestId === "bad") throw new Error("db");
      return true;
    });
    const result = await runPiiAnonymize(s, Date.now());
    expect(result).toEqual({ scanned: 2, anonymized: 1 });
  });

  it("retention window ≈ 7 лет", () => {
    const days = RETENTION_WINDOW_MS / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(2555); // 7*365
    expect(days).toBeLessThan(2560);
  });
});
