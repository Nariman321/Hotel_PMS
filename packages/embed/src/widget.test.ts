import { describe, expect, it } from "vitest";

import { buildWidgetUrl } from "./widget.js";

/**
 * Тесты построения URL встраиваемого виджета (task 8.14, Req 17.5).
 */

describe("buildWidgetUrl", () => {
  it("строит https-URL hosted-страницы виджета", () => {
    expect(
      buildWidgetUrl({
        hotelSlug: "grand-hotel",
        rootDomain: "book.hotelpms.kz",
        containerId: "x",
      }),
    ).toBe("https://book.hotelpms.kz/grand-hotel/widget");
  });

  it("добавляет locale в query", () => {
    expect(
      buildWidgetUrl({
        hotelSlug: "grand-hotel",
        rootDomain: "book.hotelpms.kz",
        containerId: "x",
        locale: "kk",
      }),
    ).toBe("https://book.hotelpms.kz/grand-hotel/widget?locale=kk");
  });
});
