import { describe, expect, it } from "vitest";

import {
  resolveEmailLanguage,
  bookingConfirmationStrings,
  staffInvitationStrings,
} from "./messages.js";
import {
  renderBookingConfirmation,
  renderStaffInvitation,
} from "./templates.js";

/**
 * Тесты React Email шаблонов и i18n (task 10.4, Req 19.7, 19.8, 19.10,
 * 19.15).
 */

describe("resolveEmailLanguage (Req 19.8 fallback на ru)", () => {
  it("принимает ru/kk/en", () => {
    expect(resolveEmailLanguage("ru")).toBe("ru");
    expect(resolveEmailLanguage("kk")).toBe("kk");
    expect(resolveEmailLanguage("en")).toBe("en");
  });

  it("резерв на ru для неизвестного/пустого", () => {
    expect(resolveEmailLanguage("de")).toBe("ru");
    expect(resolveEmailLanguage(null)).toBe("ru");
    expect(resolveEmailLanguage(undefined)).toBe("ru");
  });
});

describe("i18n строки покрывают все языки", () => {
  it("booking confirmation на всех языках", () => {
    for (const lang of ["ru", "kk", "en"] as const) {
      const s = bookingConfirmationStrings(lang);
      expect(s.subject.length).toBeGreaterThan(0);
      expect(s.confirmCta.length).toBeGreaterThan(0);
    }
  });

  it("staff invitation на всех языках", () => {
    for (const lang of ["ru", "kk", "en"] as const) {
      const s = staffInvitationStrings(lang);
      expect(s.subject.length).toBeGreaterThan(0);
      expect(s.acceptCta.length).toBeGreaterThan(0);
    }
  });
});

describe("renderBookingConfirmation (Req 19.10)", () => {
  it("HTML содержит ссылку подтверждения и данные", async () => {
    const r = await renderBookingConfirmation({
      language: "ru",
      confirmUrl: "https://app.example.kz/book/hotel/confirm/abc123",
      datesText: "01.06.2026 — 03.06.2026",
      roomTypeText: "Стандарт двухместный",
      totalText: "30 000 ₸",
    });
    expect(r.subject).toBe(bookingConfirmationStrings("ru").subject);
    expect(r.html).toContain(
      "https://app.example.kz/book/hotel/confirm/abc123",
    );
    expect(r.html).toContain("Стандарт двухместный");
    expect(r.text).toContain("30 000");
  });

  it("英 язык — английский subject", async () => {
    const r = await renderBookingConfirmation({
      language: "en",
      confirmUrl: "https://x/confirm/1",
      datesText: "d",
      roomTypeText: "Standard",
      totalText: "$1",
    });
    expect(r.subject).toBe("Confirm your booking");
  });
});

describe("renderStaffInvitation (Req 19.15)", () => {
  it("HTML содержит ссылку активации и срок действия", async () => {
    const r = await renderStaffInvitation({
      language: "ru",
      acceptUrl: "https://app.example.kz/hotel/invite/tok123",
      roleText: "Администратор стойки",
      expiresText: "07.06.2026 12:00",
    });
    expect(r.html).toContain("https://app.example.kz/hotel/invite/tok123");
    expect(r.html).toContain("Администратор стойки");
    expect(r.text).toContain("07.06.2026");
  });
});
