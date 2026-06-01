/**
 * Hotel PMS — unit-тесты инструментации латентности (task 17.2, 17.3,
 * Req 22.2–22.6, 22.9).
 *
 * Покрываем: прозрачность `withLatency` (результат/исключение),
 * запись сэмплов в sink, перцентиль (nearest-rank, граничные), скользящий
 * `LatencyAggregator` (окно, p95, устойчивое нарушение бюджета).
 *
 * Validates: Requirements 22.2, 22.3, 22.4, 22.5, 22.6, 22.9
 */

import { describe, expect, it } from "vitest";

import {
  LATENCY_METRICS,
  LatencyAggregator,
  P95_BUDGET_MS,
  percentile,
  withLatency,
  type LatencySample,
  type LatencySink,
} from "./observability";

function memorySink(): { sink: LatencySink; samples: LatencySample[] } {
  const samples: LatencySample[] = [];
  return { sink: { record: (s) => samples.push(s) }, samples };
}

describe("withLatency — прозрачность", () => {
  it("возвращает результат и пишет ok-сэмпл", async () => {
    const { sink, samples } = memorySink();
    const result = await withLatency("booking_grid", async () => 42, sink);
    expect(result).toBe(42);
    expect(samples).toHaveLength(1);
    expect(samples[0]!.metric).toBe("booking_grid");
    expect(samples[0]!.outcome).toBe("ok");
    expect(samples[0]!.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("пробрасывает исключение и пишет error-сэмпл", async () => {
    const { sink, samples } = memorySink();
    await expect(
      withLatency(
        "create_reservation",
        async () => {
          throw new Error("boom");
        },
        sink,
      ),
    ).rejects.toThrow("boom");
    expect(samples).toHaveLength(1);
    expect(samples[0]!.outcome).toBe("error");
  });
});

describe("percentile — nearest-rank", () => {
  it("пустая выборка → 0", () => {
    expect(percentile([], 95)).toBe(0);
  });

  it("p≤0 → минимум, p≥100 → максимум", () => {
    const data = [10, 20, 30, 40, 50];
    expect(percentile(data, 0)).toBe(10);
    expect(percentile(data, 100)).toBe(50);
  });

  it("p95 на 100 значениях 1..100 = 95", () => {
    const data = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(data, 95)).toBe(95);
  });

  it("p50 (медиана) nearest-rank", () => {
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
  });

  it("не мутирует входной массив", () => {
    const data = [30, 10, 20];
    percentile(data, 95);
    expect(data).toEqual([30, 10, 20]);
  });
});

describe("LATENCY_METRICS / P95_BUDGET_MS", () => {
  it("у каждой метрики есть бюджет", () => {
    for (const m of LATENCY_METRICS) {
      expect(P95_BUDGET_MS[m]).toBeGreaterThan(0);
    }
  });
});

describe("LatencyAggregator — окно и p95", () => {
  it("подрезает сэмплы за пределами окна", () => {
    const agg = new LatencyAggregator("booking_grid", 1000, 500);
    agg.add(100, 0);
    agg.add(100, 500);
    // now=2000 → cutoff=1000, оба сэмпла старше → выпадают.
    expect(agg.size(2000)).toBe(0);
  });

  it("считает p95 по сэмплам в окне", () => {
    const agg = new LatencyAggregator("booking_grid", 10_000, 1000);
    for (let i = 1; i <= 100; i += 1) {
      agg.add(i, 1000 + i); // 1..100 ms
    }
    expect(agg.p95(1101)).toBe(95);
  });
});

describe("LatencyAggregator — устойчивое нарушение (Req 22.9)", () => {
  it("нет нарушения, когда p95 в пределах бюджета", () => {
    const agg = new LatencyAggregator("register_payment", 5 * 60_000, 1000);
    for (let i = 0; i < 50; i += 1) {
      agg.add(200, i * 1000);
    }
    expect(agg.isSustainedBreach(50_000)).toBe(false);
  });

  it("нет нарушения, если превышение слишком свежее", () => {
    const agg = new LatencyAggregator("register_payment", 5 * 60_000, 1000);
    // Все сэмплы сверх бюджета, но самый ранний — 1 секунду назад.
    const now = 10 * 60_000;
    for (let i = 0; i < 30; i += 1) {
      agg.add(5000, now - 1000 + i);
    }
    expect(agg.isSustainedBreach(now, 5 * 60_000)).toBe(false);
  });

  it("есть нарушение, когда p95 сверх бюджета ≥5 минут", () => {
    const agg = new LatencyAggregator("register_payment", 6 * 60_000, 1000);
    const start = 0;
    // Сэмплы сверх бюджета, распределены на 6 минут.
    for (let i = 0; i < 60; i += 1) {
      agg.add(5000, start + i * 6000); // каждые 6с
    }
    const now = start + 60 * 6000; // 6 минут
    expect(agg.isSustainedBreach(now, 5 * 60_000)).toBe(true);
  });

  it("пустое окно → нет нарушения", () => {
    const agg = new LatencyAggregator("add_charge", 1000, 500);
    expect(agg.isSustainedBreach(10_000)).toBe(false);
  });
});
