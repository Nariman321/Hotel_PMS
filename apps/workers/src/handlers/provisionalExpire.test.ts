import { describe, expect, it, vi } from "vitest";

import {
  runProvisionalExpire,
  type ExpireStore,
  type ExpiringReservation,
} from "./provisionalExpire.js";

/**
 * Тесты оркестрации provisional-expire (task 14.2, Req 17.31).
 */

function store(
  expired: ExpiringReservation[],
  cancelImpl: (r: ExpiringReservation) => Promise<boolean>,
): { store: ExpireStore; cancel: ReturnType<typeof vi.fn> } {
  const cancel = vi.fn(cancelImpl);
  return {
    store: {
      findExpired: async () => expired,
      cancelExpired: cancel,
    },
    cancel,
  };
}

describe("runProvisionalExpire", () => {
  it("отменяет все истёкшие брони", async () => {
    const expired = [
      { id: "r1", tenantId: "t1" },
      { id: "r2", tenantId: "t1" },
    ];
    const { store: s, cancel } = store(expired, async () => true);
    const result = await runProvisionalExpire(s, Date.now());
    expect(result).toEqual({ scanned: 2, cancelled: 2 });
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("не считает брони, которые уже не PROVISIONAL (cancel → false)", async () => {
    const expired = [
      { id: "r1", tenantId: "t1" },
      { id: "r2", tenantId: "t1" },
    ];
    const { store: s } = store(expired, async (r) => r.id === "r1");
    const result = await runProvisionalExpire(s, Date.now());
    expect(result).toEqual({ scanned: 2, cancelled: 1 });
  });

  it("ошибка по одной броне не срывает остальные", async () => {
    const expired = [
      { id: "bad", tenantId: "t1" },
      { id: "ok", tenantId: "t1" },
    ];
    const { store: s } = store(expired, async (r) => {
      if (r.id === "bad") {
        throw new Error("db error");
      }
      return true;
    });
    const result = await runProvisionalExpire(s, Date.now());
    expect(result).toEqual({ scanned: 2, cancelled: 1 });
  });

  it("пустой скан → 0/0", async () => {
    const { store: s } = store([], async () => true);
    const result = await runProvisionalExpire(s, Date.now());
    expect(result).toEqual({ scanned: 0, cancelled: 0 });
  });
});
