"use client";

import { useEffect } from "react";

/**
 * Hotel PMS — репортер высоты iframe виджета (task 8.14, Req 17.5).
 *
 * Внутри встраиваемого iframe замеряет высоту контента и шлёт её
 * родительской странице отеля через `postMessage` (`hotel-pms:resize`),
 * чтобы embed-скрипт подгонял высоту iframe без вертикального скролла.
 * `targetOrigin = "*"` допустимо: сообщение не содержит секретов, только
 * число-высоту; embed-loader сам проверяет origin отправителя.
 */
export function IframeHeightReporter(): null {
  useEffect(() => {
    if (typeof window === "undefined" || window.parent === window) {
      return;
    }
    const post = (): void => {
      const height = document.documentElement.scrollHeight;
      window.parent.postMessage({ type: "hotel-pms:resize", height }, "*");
    };
    post();
    const observer = new ResizeObserver(post);
    observer.observe(document.documentElement);
    window.addEventListener("load", post);
    return () => {
      observer.disconnect();
      window.removeEventListener("load", post);
    };
  }, []);
  return null;
}
