/**
 * Hotel PMS — health endpoint воркеров (task 14.1).
 *
 * Минимальный HTTP-сервер на `node:http`, отдающий `200 {"status":"ok"}`
 * на `GET /health` (и `/`), иначе 404. Нужен оркестраторам (Fly.io /
 * Railway / k8s) для liveness/readiness-проб. Порт — `WORKERS_HEALTH_PORT`
 * (по умолчанию 8080). Сервер останавливается при graceful shutdown.
 */

import { createServer, type Server } from "node:http";

export function startHealthServer(
  isHealthy: () => boolean,
  port: number = Number(process.env.WORKERS_HEALTH_PORT ?? "8080"),
): Server {
  const server = createServer((req, res) => {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/")) {
      const healthy = isHealthy();
      res.writeHead(healthy ? 200 : 503, {
        "Content-Type": "application/json",
      });
      res.end(JSON.stringify({ status: healthy ? "ok" : "degraded" }));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
  server.listen(port);
  return server;
}
