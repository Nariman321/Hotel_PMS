import { LOCALE_COOKIE_NAME, THEME_COOKIE_NAME } from "@/lib/preferences";

/**
 * Hotel PMS — inline bootstrap-скрипт темы для устранения FOUC
 * (task 2.10, Req 14.4).
 *
 * Рендерится в `<head>` корневого layout'а ДО body. Скрипт делает
 * единственную, самую раннюю операцию: смотрит cookie `pms_theme` и,
 * если её нет, ориентируется на `prefers-color-scheme`, после чего
 * добавляет/убирает класс `.dark` на `<html>`. Без этого `<html
 * class="ru">`-разметка приходит с сервера без `.dark`, и при системной
 * тёмной теме у пользователя промелькнул бы светлый интерфейс.
 *
 * Безопасность: скрипт инлайн, статически известный, без подстановок
 * пользовательского ввода. CSP `script-src 'self' 'unsafe-inline'`
 * допустим для статических inline-bootstrap скриптов; продакшен
 * конфигурация добавит nonce/hash в фазе деплоя.
 *
 * Замена при подключении next-themes (task 12.3): `next-themes`
 * генерирует свой собственный bootstrap-скрипт — наш просто удаляется
 * вместе с этим компонентом. До тех пор это самый дешёвый способ
 * выполнить Req 14.4 без новых зависимостей.
 */
const SCRIPT = `
(function () {
  try {
    var COOKIE_THEME = ${JSON.stringify(THEME_COOKIE_NAME)};
    var COOKIE_LOCALE = ${JSON.stringify(LOCALE_COOKIE_NAME)};
    function readCookie(name) {
      var match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.$?*|{}()\\[\\]\\\\\\/+^]/g, "\\\\$&") + "=([^;]*)"));
      return match ? decodeURIComponent(match[1]) : null;
    }
    var theme = readCookie(COOKIE_THEME);
    var resolved;
    if (theme === "dark" || theme === "light") {
      resolved = theme;
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      resolved = "dark";
    } else {
      resolved = "light";
    }
    var root = document.documentElement;
    if (resolved === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    var locale = readCookie(COOKIE_LOCALE);
    if (locale === "ru" || locale === "kk" || locale === "en") {
      root.setAttribute("lang", locale);
    }
  } catch (_) { /* no-op: лучше серверный default, чем падение */ }
})();
`.trim();

/**
 * Inline-скрипт `<script>` без атрибутов async/defer: должен исполниться
 * синхронно до первой отрисовки. `dangerouslySetInnerHTML` — намеренно:
 * содержимое статическое, не зависит от пользовательского ввода.
 */
export function ThemeBootstrapScript(): JSX.Element {
  return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
