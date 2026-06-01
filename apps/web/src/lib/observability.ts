/**
 * Hotel PMS — инструментация латентности критичных Server Actions
 * (task 17.2, Req 22.2–22.6).
 *
 * Чистый, тестируемый модуль без жёсткой привязки к конкретному APM.
 * Каждый критичный путь оборачивается в `withLatency(metric, fn)`,
 * который замеряет длительность, классифицирует результат (ok/error) и
 * отдаёт сэмпл в `LatencySink`. Дефолтный sink — структурный лог в
 * stdout (его парсит лог-пайплайн / OTel collector). Реальная отправка в
 * Sentry/OpenTelemetry подключается в task 17.1 по `SENTRY_DSN` — здесь
 * мы лишь предоставляем точку подключения (`setLatencySink`).
 *
 * Чистая статистика (`percentile`, `LatencyAggregator`) вынесена сюда,
 * чтобы алёрт p95 (task 17.3) считался детерминированно и покрывался
 * unit-тестами без реального APM.
 */

/** Критичные метрики латентности (design §18.1, Req 22.2–22.6). */
export const LATENCY_METRICS = [
  "booking_grid", // Req 22.2
  "create_reservation", // Req 22.3
  "booking_engine_search", // Req 22.4
  "booking_engine_submit", // Req 22.5
  "register_payment", // Req 22.6
  "add_charge", // Req 22.6
] as const;

export type LatencyMetric = (typeof LATENCY_METRICS)[number];

/** Один замер латентности. */
export interface LatencySample {
  readonly metric: LatencyMetric;
  readonly durationMs: number;
  readonly outcome: "ok" | "error";
  readonly at: number;
}

/** Приёмник сэмплов латентности. */
export interface LatencySink {
  record(sample: LatencySample): void;
}

/**
 * Дефолтный sink — структурный лог. Формат стабилен и парсится
 * лог-коллектором: `[latency] metric=… ms=… outcome=…`.
 */
export const consoleLatencySink: LatencySink = {
  record(sample) {
    // eslint-disable-next-line no-console
    console.log(
      `[latency] metric=${sample.metric} ms=${sample.durationMs.toFixed(1)} ` +
        `outcome=${sample.outcome}`,
    );
  },
};

let activeSink: LatencySink = consoleLatencySink;

/** Подменяет sink (task 17.1: Sentry/OTel; тесты: in-memory). */
export function setLatencySink(sink: LatencySink): void {
  activeSink = sink;
}

/** Возвращает sink к дефолтному (для изоляции тестов). */
export function resetLatencySink(): void {
  activeSink = consoleLatencySink;
}

/** Монотонные миллисекунды (perf_hooks в Node, fallback на Date). */
function nowMs(): number {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    return performance.now();
  }
  return Date.now();
}

/**
 * Оборачивает асинхронную операцию замером латентности. Прокидывает
 * результат/исключение без изменений (инструментация прозрачна):
 *
 *   const result = await withLatency("create_reservation", () =>
 *     doCreateReservation(input),
 *   );
 *
 * При исключении сэмпл помечается `outcome: "error"` и ошибка
 * пробрасывается дальше — поведение бизнес-логики не меняется.
 */
export async function withLatency<T>(
  metric: LatencyMetric,
  fn: () => Promise<T>,
  sink: LatencySink = activeSink,
): Promise<T> {
  const start = nowMs();
  try {
    const result = await fn();
    sink.record({
      metric,
      durationMs: nowMs() - start,
      outcome: "ok",
      at: Date.now(),
    });
    return result;
  } catch (err) {
    sink.record({
      metric,
      durationMs: nowMs() - start,
      outcome: "error",
      at: Date.now(),
    });
    throw err;
  }
}

/**
 * Перцентиль `p` (0..100) по выборке длительностей методом ближайшего
 * ранга (nearest-rank). Детерминирован; не мутирует вход.
 *   - пустая выборка → 0;
 *   - p ≤ 0 → минимум, p ≥ 100 → максимум.
 */
export function percentile(samplesMs: readonly number[], p: number): number {
  if (samplesMs.length === 0) {
    return 0;
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  if (p <= 0) {
    return sorted[0]!;
  }
  if (p >= 100) {
    return sorted[sorted.length - 1]!;
  }
  // Nearest-rank: rank = ceil(p/100 * N), индекс rank-1.
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index]!;
}

/** Порог нарушения p95: интервал «устойчивости» нарушения (Req 22.9). */
export const P95_BREACH_SUSTAINED_MS = 5 * 60 * 1000; // 5 минут (task 17.3)

/** Бюджеты p95 на критичные метрики, мс (design §18.1, Req 22.2–22.6). */
export const P95_BUDGET_MS: Record<LatencyMetric, number> = {
  booking_grid: 1000, // Req 22.2
  create_reservation: 1500, // Req 22.3
  booking_engine_search: 1000, // Req 22.4
  booking_engine_submit: 2000, // Req 22.5
  register_payment: 1000, // Req 22.6
  add_charge: 1000, // Req 22.6
};

/**
 * Скользящий агрегатор латентности по одной метрике. Хранит сэмплы в
 * пределах окна `windowMs` и умеет считать p95 и определять устойчивое
 * нарушение бюджета (task 17.3, Req 22.9): нарушение считается
 * «устойчивым», если самый ранний сэмпл сверх бюджета в окне старше
 * `sustainedMs` и p95 всё ещё превышает бюджет.
 */
export class LatencyAggregator {
  private readonly samples: Array<{ ms: number; at: number }> = [];

  constructor(
    private readonly metric: LatencyMetric,
    private readonly windowMs: number = P95_BREACH_SUSTAINED_MS,
    private readonly budgetMs: number = P95_BUDGET_MS[metric],
  ) {}

  /** Добавляет сэмпл и подрезает окно относительно `now`. */
  add(durationMs: number, now: number = Date.now()): void {
    this.samples.push({ ms: durationMs, at: now });
    this.prune(now);
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0]!.at < cutoff) {
      this.samples.shift();
    }
  }

  /** Текущий p95 по окну. */
  p95(now: number = Date.now()): number {
    this.prune(now);
    return percentile(
      this.samples.map((s) => s.ms),
      95,
    );
  }

  /**
   * Устойчивое нарушение p95 (Req 22.9): p95 окна превышает бюджет И
   * нарушение длится не меньше `sustainedMs` (есть сэмпл сверх бюджета
   * старше порога устойчивости).
   */
  isSustainedBreach(
    now: number = Date.now(),
    sustainedMs: number = this.windowMs,
  ): boolean {
    this.prune(now);
    if (this.samples.length === 0) {
      return false;
    }
    if (this.p95(now) <= this.budgetMs) {
      return false;
    }
    const earliestOverBudget = this.samples.find((s) => s.ms > this.budgetMs);
    if (!earliestOverBudget) {
      return false;
    }
    return now - earliestOverBudget.at >= sustainedMs;
  }

  /** Размер текущего окна (для диагностики/тестов). */
  size(now: number = Date.now()): number {
    this.prune(now);
    return this.samples.length;
  }
}
