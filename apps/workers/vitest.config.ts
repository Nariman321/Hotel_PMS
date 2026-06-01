import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Hotel PMS — vitest config для `apps/workers` (введён в task 10.2).
 *
 * Покрывает unit-тесты на чистую логику воркеров (провайдер-селект,
 * retry-политика, рендер метаданных письма). Интеграция с реальной
 * pg-boss / PostgreSQL — в фазе 18 (integration harness).
 *
 * `@/` алиас совпадает с `tsconfig.json` (`paths: { "@/*": ["./src/*"] }`).
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
