/**
 * Hotel PMS — unit-тесты enforcement лимита Room (task 3.8, Req 11.5).
 *
 * Покрываем чистую функцию `evaluateRoomLimit`: блок при
 * `currentRoomCount >= roomLimit`, отсутствие плана → без ограничения,
 * граничные значения.
 *
 * Validates: Requirement 11.5
 */

import { describe, expect, it } from "vitest";

import { evaluateRoomLimit } from "./plan-limit";

describe("evaluateRoomLimit — Req 11.5 (блок при count >= limit)", () => {
  it.each<[count: number, limit: number, allowed: boolean]>([
    [0, 5, true],
    [4, 5, true], // последний свободный слот
    [5, 5, false], // ровно на лимите → блок (>=)
    [6, 5, false], // сверх лимита → блок
    [0, 1, true],
    [1, 1, false],
    [99, 100, true],
    [100, 100, false],
  ])("count=%i limit=%i → allowed=%s", (count, limit, allowed) => {
    const decision = evaluateRoomLimit(count, limit);
    expect(decision.allowed).toBe(allowed);
    expect(decision.roomLimit).toBe(limit);
  });

  it("allows creation when no plan is assigned (null limit)", () => {
    const decision = evaluateRoomLimit(1000, null);
    expect(decision.allowed).toBe(true);
    expect(decision.roomLimit).toBeNull();
  });

  it("allows creation when limit is undefined", () => {
    const decision = evaluateRoomLimit(1000, undefined);
    expect(decision.allowed).toBe(true);
    expect(decision.roomLimit).toBeNull();
  });

  it("blocks at the boundary even when count and limit are large equal numbers", () => {
    expect(evaluateRoomLimit(10_000, 10_000).allowed).toBe(false);
  });

  it("allows the very first room when limit is 1 and count is 0", () => {
    const decision = evaluateRoomLimit(0, 1);
    expect(decision.allowed).toBe(true);
  });
});
