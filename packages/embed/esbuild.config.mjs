import { build } from "esbuild";

/**
 * Hotel PMS — сборка встраиваемого виджета (task 8.14, Req 17.5).
 *
 * Один IIFE-бандл `dist/widget.js`, который отель подключает тегом
 * <script>. Минифицирован, без внешних зависимостей, target — широкий
 * круг браузеров (es2018), чтобы работать на сайтах отелей.
 */
await build({
  entryPoints: ["src/widget.ts"],
  outfile: "dist/widget.js",
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2018"],
  platform: "browser",
  sourcemap: true,
  legalComments: "none",
});

// eslint-disable-next-line no-console
console.log("[embed] widget.js built");
