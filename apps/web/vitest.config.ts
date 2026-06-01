import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Hotel PMS — vitest config для `apps/web` (введён в task 2.6).
 *
 * Покрывает unit-тесты на чистую логику в `src/lib/**` (например, ядро
 * RBAC `rbac.ts`). Тесты на server-only обвязку (`require-role.ts`,
 * NextAuth `auth()`) сюда НЕ входят: они требуют поднятого Next.js
 * runtime и появятся вместе с интеграционным harness в фазе 18.
 *
 * `@/` алиас совпадает с `tsconfig.json` (`paths: { "@/*": ["./src/*"] }`),
 * чтобы импорты в тестах писались так же, как в продакшен-коде.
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
