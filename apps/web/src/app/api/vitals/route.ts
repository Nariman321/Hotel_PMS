import { type NextRequest } from "next/server";

/**
 * Hotel PMS — приёмник Web Vitals (task 12.10, Req 14.8, 14.9).
 *
 * Принимает beacon'ы от `WebVitalsReporter` и логирует метрики. Пороговые
 * значения: LCP ≤2.5с (Req 14.8), INP ≤200мс (Req 14.9). Полноценная
 * отправка в Sentry/OTel — фаза 17 (по `SENTRY_DSN`); здесь — структурный
 * лог и пометка нарушений порога. Публичный (без сессии) — это RUM с
 * клиента; данные не чувствительны.
 */

export const dynamic = "force-dynamic";

interface VitalPayload {
  name?: string;
  value?: number;
  rating?: string;
  path?: string;
}

/** Пороги Core Web Vitals для пометки нарушений (Req 14.8, 14.9). */
const THRESHOLDS: Record<string, number> = {
  LCP: 2500, // мс (Req 14.8)
  INP: 200, // мс (Req 14.9)
  CLS: 0.1, // безразмерная
};

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const data = (await request.json()) as VitalPayload;
    const name = typeof data.name === "string" ? data.name : "unknown";
    const value = typeof data.value === "number" ? data.value : -1;
    const threshold = THRESHOLDS[name];
    const breached = threshold !== undefined && value > threshold;
    // eslint-disable-next-line no-console
    console.log(
      `[web-vitals] ${name}=${value.toFixed(1)} rating=${data.rating ?? "?"} ` +
        `path=${data.path ?? "?"}${breached ? " THRESHOLD_BREACH" : ""}`,
    );
  } catch {
    // Игнорируем битые payload'ы — телеметрия best-effort.
  }
  // 204 No Content — beacon ничего не ждёт в ответ.
  return new Response(null, { status: 204 });
}
