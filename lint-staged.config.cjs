/**
 * lint-staged configuration for the Hotel PMS monorepo.
 *
 * - Prettier форматирует все поддерживаемые файлы.
 * - ESLint запускается только для файлов внутри `apps/**`,
 *   потому что монорепо не имеет общего root ESLint config;
 *   `apps/web` использует `eslint-config-next`.
 * - typecheck выполняется отдельно из .husky/pre-commit
 *   для всего проекта, потому что любой staged файл может
 *   повлиять на типы за пределами своего изменения.
 *
 * lint-staged matches paths relative to repo root, поэтому
 * `**` нужен для рекурсивного матчинга.
 */
module.exports = {
  // Apps: prettier + eslint (есть локальный ESLint config)
  "apps/**/*.{ts,tsx,js,jsx}": ["prettier --write", "eslint --fix --max-warnings 0"],
  // Packages: только prettier (отдельный ESLint config будет добавлен позже)
  "packages/**/*.{ts,tsx,js,jsx}": ["prettier --write"],
  // Текстовые/конфиг-файлы во всём репозитории
  "**/*.{json,md,yml,yaml,css}": ["prettier --write"],
};
