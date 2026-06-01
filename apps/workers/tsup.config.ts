import { defineConfig } from "tsup";

/**
 * Конфигурация tsup для воркеров Hotel PMS.
 *
 * Пакет `@hotel-pms/shared` поставляется как TypeScript-исходники
 * (см. `packages/shared/package.json` → `exports`). По умолчанию tsup
 * считает все зависимости из `dependencies` внешними и оставляет их
 * как `import`-ы; node при запуске собранного `dist/index.js` не умеет
 * читать `.ts` из `node_modules/@hotel-pms/shared`. Поэтому мы явно
 * перечисляем shared-пакет в `noExternal`, чтобы tsup инлайнил его
 * исходники в выходной бандл.
 */
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node20",
  clean: true,
  sourcemap: true,
  noExternal: ["@hotel-pms/shared"],
});
