/**
 * Hotel PMS — `returnTo` sanitizer / open-redirect guard (task 2.7).
 *
 * Req 2.9  — неаутентифицированный пользователь на защищённом маршруте
 *            редиректится на `/login`.
 * Req 2.10 — при истечении сессии System сохраняет исходный URL и после
 *            успешного входа возвращает пользователя на него.
 *
 * Этот модуль НАМЕРЕННО без runtime-зависимостей (только встроенный
 * `URL`), чтобы:
 *   - исполняться в edge-runtime middleware (`apps/web/src/middleware.ts`),
 *     где нет Node-only API;
 *   - тестироваться в обычном Node-окружении vitest без подъёма Next.js.
 *
 * Угроза, которую закрываем — **open redirect**. `returnTo` приходит из
 * URL (query-параметр) и из скрытого поля формы логина, то есть полностью
 * контролируется (или подделывается) клиентом. Если бы мы редиректили на
 * произвольное значение, атакующий мог бы прислать жертве ссылку вида
 * `/login?returnTo=https://evil.example` и после входа увести её на
 * фишинговый домен. Поэтому принимаем ТОЛЬКО внутренние относительные
 * пути того же origin; всё остальное → безопасный fallback.
 */

/** Безопасный путь по умолчанию, если `returnTo` отсутствует или невалиден. */
export const DEFAULT_RETURN_TO = "/";

/**
 * Разумный потолок длины: защищает от попыток затолкать гигантскую строку
 * в cookie/URL. Совпадает с `redirectTo` лимитом в login-форме (2000).
 */
const MAX_RETURN_TO_LENGTH = 2000;

/**
 * Управляющие символы (C0 + DEL), которые нельзя пускать в Location:
 * перевод строки / возврат каретки позволяют header-инъекции, остальные —
 * мусор, который только запутывает парсер браузера.
 */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Внутренние служебные пути, на которые НЕ имеет смысла возвращать
 * пользователя после входа: это привело бы к циклу `/login → /login`
 * либо к немедленному выходу. Считаем их невалидным `returnTo`.
 */
const LOOP_PATHS: ReadonlySet<string> = new Set(["/login", "/logout"]);

/**
 * Origin-заглушка для безопасного резолва относительного пути через `URL`.
 * Любой абсолютный или protocol-relative ввод после резолва даст origin,
 * отличный от этого, — и будет отклонён.
 */
const SENTINEL_ORIGIN = "https://internal.invalid";

/**
 * Возвращает `true`, если путь указывает на служебный маршрут, на который
 * не нужно возвращаться после логина (предотвращает redirect-петли).
 */
function isLoopPath(pathname: string): boolean {
  if (LOOP_PATHS.has(pathname)) {
    return true;
  }
  // `/login/...` и `/logout/...` тоже считаем петлёй.
  for (const loop of LOOP_PATHS) {
    if (pathname.startsWith(`${loop}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Санитизирует кандидата на `returnTo` и возвращает безопасный для
 * редиректа относительный путь (`pathname[?search][#hash]`) либо
 * `fallback`, если ввод нельзя считать безопасным внутренним путём.
 *
 * Принимаются только:
 *   - непустые строки длиной ≤ 2000;
 *   - начинающиеся с одиночного `/` (относительный путь того же origin);
 *   - без `//` в начале (protocol-relative `//evil.com`);
 *   - без обратных слэшей (браузеры нормализуют `\` → `/`, что открывает
 *     обход вида `/\evil.com`);
 *   - без управляющих символов (защита от CRLF-инъекций в Location);
 *   - резолвящиеся через `URL` обратно в тот же origin;
 *   - не указывающие на служебные `/login` / `/logout` (анти-петля).
 *
 * Возвращаемое значение — НОРМАЛИЗОВАННЫЙ путь (например, `/a/../b`
 * сворачивается в `/b`), что дополнительно срезает попытки path-traversal
 * трюков. Абсолютные URL, иные схемы (`javascript:`, `data:`, `http://`,
 * `https://`), `mailto:` и т.п. отклоняются.
 */
export function sanitizeReturnTo(
  value: string | null | undefined,
  fallback: string = DEFAULT_RETURN_TO,
): string {
  if (typeof value !== "string") {
    return fallback;
  }
  if (value.length === 0 || value.length > MAX_RETURN_TO_LENGTH) {
    return fallback;
  }
  // Должен быть относительным путём от корня.
  if (!value.startsWith("/")) {
    return fallback;
  }
  // Protocol-relative (`//host`) и backslash-обход (`/\host`).
  if (value.startsWith("//") || value.startsWith("/\\")) {
    return fallback;
  }
  // Любой обратный слэш — в топку (браузеры трактуют `\` как `/`).
  if (value.includes("\\")) {
    return fallback;
  }
  // CRLF и прочие управляющие символы.
  if (CONTROL_CHARS.test(value)) {
    return fallback;
  }

  // Финальная строгая проверка: резолвим относительно sentinel-origin и
  // убеждаемся, что origin не "уехал" (т.е. ввод действительно остался
  // внутренним путём, а не превратился в абсолютный/cross-origin URL).
  try {
    const resolved = new URL(value, SENTINEL_ORIGIN);
    if (resolved.origin !== SENTINEL_ORIGIN) {
      return fallback;
    }
    const clean = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    // Повторно отсекаем `//`-начало после нормализации (defense-in-depth).
    if (!clean.startsWith("/") || clean.startsWith("//")) {
      return fallback;
    }
    if (isLoopPath(resolved.pathname)) {
      return fallback;
    }
    return clean;
  } catch {
    // Малформенный URL (например, битое percent-кодирование) → fallback.
    return fallback;
  }
}
