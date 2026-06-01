/**
 * @type {import('next').NextConfig}
 *
 * `output: "standalone"` готовит self-contained сборку для Docker (будущая фаза 20).
 * На Windows без Developer Mode шаг копирования traced-файлов падает по EPERM из-за
 * symlink-ограничений pnpm + Windows, поэтому standalone включается только когда
 * переменная окружения `NEXT_OUTPUT_STANDALONE=1` выставлена явно (CI/Docker).
 */
const createNextIntlPlugin = require("next-intl/plugin");

// next-intl plugin: путь к request-конфигу (task 12.8). Оборачивает
// nextConfig и подключает серверный resolver сообщений/локали.
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig = {
  reactStrictMode: true,
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  /**
   * `transpilePackages` обязателен для workspace-пакетов, которые
   * экспортируются как TypeScript-исходники (см. `packages/shared`):
   * Next.js 14 по умолчанию не трогает node_modules через SWC, и без
   * этой опции запрос `import { ... } from "@hotel-pms/shared"`
   * упадёт с "ParseError: Unexpected token" на голом TS.
   */
  transpilePackages: ["@hotel-pms/shared", "@hotel-pms/db"],
  experimental: {
    typedRoutes: true,
  },
  images: {
    unoptimized: false,
  },
  /**
   * Внутри `packages/shared` мы используем `module: NodeNext`,
   * который требует явные расширения `.js` в относительных импортах
   * TypeScript-исходников (это стандарт ESM Node). Webpack по умолчанию
   * этого не понимает и пытается найти именно файл `./money.js`,
   * которого на диске нет (есть `./money.ts`).
   *
   * `resolve.extensionAlias` — каноническое решение: говорим webpack,
   * что для импорта `*.js` сначала нужно искать `*.ts`/`*.tsx`, и
   * только потом `*.js`. Это покрывает и наши собственные сорцы,
   * и любой будущий esm-пакет с тем же подходом.
   */
  webpack: (config) => {
    config.resolve = config.resolve ?? {};
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};

module.exports = withNextIntl(nextConfig);
