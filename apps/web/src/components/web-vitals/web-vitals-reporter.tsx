"use client";

import { useEffect } from "react";
import { onCLS, onINP, onLCP, onFCP, onTTFB, type Metric } from "web-vitals";

/**
 * Hotel PMS — репортер Web Vitals (task 12.10, Req 14.8, 14.9).
 *
 * Собирает Core Web Vitals (LCP ≤2.5с — Req 14.8, INP ≤200мс — Req 14.9,
 * плюс CLS/FCP/TTFB) на эталонном клиенте и отправляет их beacon'ом на
 * `/api/vitals`. Серверный приёмник логирует метрики; интеграция с Sentry
 * подключается там по `SENTRY_DSN` (фаза 17). Компонент невидимый —
 * монтируется один раз в корневом layout.
 *
 * `web-vitals` атрибутирует метрики к реальным пользовательским
 * взаимодействиям, поэтому это полевые (RUM) данные, а не лабораторные.
 */
function report(metric: Metric): void {
  try {
    const body = JSON.stringify({
      name: metric.name,
      value: metric.value,
      rating: metric.rating,
      id: metric.id,
      navigationType: metric.navigationType,
      path: typeof window !== "undefined" ? window.location.pathname : "",
    });
    // sendBeacon переживает unload; fetch keepalive — фолбэк.
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/vitals", body);
    } else {
      void fetch("/api/vitals", { method: "POST", body, keepalive: true });
    }
  } catch {
    // Телеметрия не должна влиять на UX — глушим ошибки.
  }
}

export function WebVitalsReporter(): null {
  useEffect(() => {
    onLCP(report);
    onINP(report);
    onCLS(report);
    onFCP(report);
    onTTFB(report);
  }, []);
  return null;
}
