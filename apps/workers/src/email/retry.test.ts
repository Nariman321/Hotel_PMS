import { describe, expect, it } from "vitest";

import {
  BASE_RETRY_DELAY_MS,
  MAX_EMAIL_ATTEMPTS,
  MAX_EMAIL_RETRIES,
  failureOutcome,
  retryDelayMs,
  shouldRetryAfterFailure,
} from "./retry.js";

/**
 * Тесты retry-политики писем (task 10.2, Req 19.4, 19.5, design §14.2).
 */

describe("retryDelayMs (1/2/4/8/16 мин)", () => {
  it("экспоненциальный backoff от 1 минуты", () => {
    expect(retryDelayMs(1)).toBe(60_000); // 1 мин
    expect(retryDelayMs(2)).toBe(120_000); // 2 мин
    expect(retryDelayMs(3)).toBe(240_000); // 4 мин
    expect(retryDelayMs(4)).toBe(480_000); // 8 мин
    expect(retryDelayMs(5)).toBe(960_000); // 16 мин
  });

  it("база — 1 минута", () => {
    expect(BASE_RETRY_DELAY_MS).toBe(60_000);
  });
});

describe("shouldRetryAfterFailure (Req 19.4: до 5 повторов)", () => {
  it("повтор после попыток 1..5", () => {
    expect(shouldRetryAfterFailure(1)).toBe(true);
    expect(shouldRetryAfterFailure(5)).toBe(true);
  });

  it("после 6-й попытки (5 повторов исчерпаны) — стоп", () => {
    expect(shouldRetryAfterFailure(6)).toBe(false);
    expect(shouldRetryAfterFailure(7)).toBe(false);
  });

  it("лимиты: 5 повторов, 6 попыток всего", () => {
    expect(MAX_EMAIL_RETRIES).toBe(5);
    expect(MAX_EMAIL_ATTEMPTS).toBe(6);
  });
});

describe("failureOutcome (Req 19.4, 19.5)", () => {
  it("retry с задержкой, пока не исчерпаны повторы", () => {
    expect(failureOutcome(1)).toEqual({ kind: "retry", delayMs: 60_000 });
    expect(failureOutcome(5)).toEqual({ kind: "retry", delayMs: 960_000 });
  });

  it("failed после 6-й неудачной попытки", () => {
    expect(failureOutcome(6)).toEqual({ kind: "failed" });
  });
});
