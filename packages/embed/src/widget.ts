/**
 * Hotel PMS — встраиваемый виджет Booking_Engine (task 8.14, Req 17.5).
 *
 * Этот скрипт отель подключает на свой сайт одним тегом:
 *
 *   <script src="https://book.{rootDomain}/embed/widget.js"
 *           data-hotel-slug="grand-hotel"
 *           data-root-domain="book.hotelpms.kz"
 *           async></script>
 *
 * Скрипт монтирует `<iframe>` на публичную hosted-страницу
 * `https://book.{rootDomain}/{hotelSlug}/widget` в контейнер
 * `#hotel-pms-booking` (или создаёт его на месте тега). Кросс-доменная
 * связь (авто-высота) — через `postMessage` с проверкой origin.
 *
 * Изоляция в iframe выбрана осознанно (design.md Open Question 11): CSP
 * отеля не влияет на наш JS, наши стили не конфликтуют со стилями отеля,
 * а PII гостя вводится на нашем origin, а не на странице отеля.
 */

interface WidgetConfig {
  readonly hotelSlug: string;
  readonly rootDomain: string;
  readonly containerId: string;
  readonly locale?: string;
}

const IFRAME_ID = "hotel-pms-booking-iframe";
const DEFAULT_CONTAINER_ID = "hotel-pms-booking";
const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/;

/** Читает конфиг из data-атрибутов тега <script>, который нас подключил. */
function readConfig(): WidgetConfig | null {
  const current =
    (document.currentScript as HTMLScriptElement | null) ??
    // Фолбэк: последний <script> с нашим data-hotel-slug.
    (Array.from(document.querySelectorAll("script[data-hotel-slug]")).pop() as
      | HTMLScriptElement
      | undefined) ??
    null;
  if (!current) {
    return null;
  }
  const hotelSlug = current.getAttribute("data-hotel-slug") ?? "";
  const rootDomain = current.getAttribute("data-root-domain") ?? "";
  const containerId =
    current.getAttribute("data-container-id") ?? DEFAULT_CONTAINER_ID;
  const locale = current.getAttribute("data-locale") ?? undefined;

  if (!SLUG_REGEX.test(hotelSlug) || rootDomain.length === 0) {
    // eslint-disable-next-line no-console
    console.error(
      "[hotel-pms-embed] invalid data-hotel-slug / data-root-domain",
    );
    return null;
  }
  return { hotelSlug, rootDomain, containerId, locale };
}

/** Находит контейнер или создаёт его рядом с тегом скрипта. */
function resolveContainer(config: WidgetConfig): HTMLElement {
  const existing = document.getElementById(config.containerId);
  if (existing) {
    return existing;
  }
  const container = document.createElement("div");
  container.id = config.containerId;
  const script = document.currentScript as HTMLScriptElement | null;
  if (script && script.parentNode) {
    script.parentNode.insertBefore(container, script);
  } else {
    document.body.appendChild(container);
  }
  return container;
}

/** Строит безопасный https-URL hosted-страницы виджета. */
export function buildWidgetUrl(config: WidgetConfig): string {
  const base = `https://${config.rootDomain}/${config.hotelSlug}/widget`;
  const params = new URLSearchParams();
  if (config.locale) {
    params.set("locale", config.locale);
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Монтирует iframe в контейнер. */
function mountIframe(
  config: WidgetConfig,
  container: HTMLElement,
): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  iframe.id = IFRAME_ID;
  iframe.src = buildWidgetUrl(config);
  iframe.title = "Онлайн-бронирование";
  iframe.loading = "lazy";
  iframe.style.width = "100%";
  iframe.style.border = "0";
  iframe.style.minHeight = "640px";
  iframe.setAttribute("allow", "payment");
  // sandbox: разрешаем формы/скрипты/попапы нашего origin, но не top-navigation.
  iframe.setAttribute(
    "sandbox",
    "allow-scripts allow-forms allow-same-origin allow-popups",
  );
  container.appendChild(iframe);
  return iframe;
}

/** Подписка на postMessage от нашего iframe (авто-высота). */
function listenForResize(
  config: WidgetConfig,
  iframe: HTMLIFrameElement,
): void {
  const expectedOrigin = `https://${config.rootDomain}`;
  window.addEventListener("message", (event: MessageEvent) => {
    // Безопасность: принимаем сообщения только от нашего origin.
    if (event.origin !== expectedOrigin) {
      return;
    }
    const data = event.data as { type?: string; height?: number } | null;
    if (
      data &&
      data.type === "hotel-pms:resize" &&
      typeof data.height === "number"
    ) {
      iframe.style.height = `${Math.max(320, Math.round(data.height))}px`;
    }
  });
}

/** Инициализация виджета (идемпотентно — повторный запуск не дублирует iframe). */
export function initWidget(): void {
  if (document.getElementById(IFRAME_ID)) {
    return;
  }
  const config = readConfig();
  if (!config) {
    return;
  }
  const container = resolveContainer(config);
  const iframe = mountIframe(config, container);
  listenForResize(config, iframe);
}

// Автозапуск при загрузке (скрипт подключается с `async`).
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initWidget);
  } else {
    initWidget();
  }
}
