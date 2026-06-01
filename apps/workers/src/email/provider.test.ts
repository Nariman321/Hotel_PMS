import { describe, expect, it } from "vitest";

import {
  TestModeProvider,
  readSmtpConfigFromEnv,
  selectProvider,
  selectProviderKind,
} from "./provider.js";

/**
 * Тесты выбора email-провайдера (task 10.3, Req 19.1, 19.29, design §14.4).
 */

describe("selectProviderKind (design §14.4)", () => {
  it("EMAIL_TEST_MODE=true → test (приоритет)", () => {
    expect(
      selectProviderKind({
        EMAIL_TEST_MODE: "true",
        RESEND_API_KEY: "x",
      } as never),
    ).toBe("test");
  });

  it("есть RESEND_API_KEY → resend", () => {
    expect(selectProviderKind({ RESEND_API_KEY: "re_123" } as never)).toBe(
      "resend",
    );
  });

  it("иначе → smtp", () => {
    expect(selectProviderKind({} as never)).toBe("smtp");
  });

  it("EMAIL_TEST_MODE=TRUE регистронезависим", () => {
    expect(selectProviderKind({ EMAIL_TEST_MODE: "TRUE" } as never)).toBe(
      "test",
    );
  });
});

describe("readSmtpConfigFromEnv", () => {
  it("null, если SMTP_HOST не задан", () => {
    expect(readSmtpConfigFromEnv({} as never)).toBeNull();
  });

  it("парсит host/port и secure по 465", () => {
    const cfg = readSmtpConfigFromEnv({
      SMTP_HOST: "smtp.example.kz",
      SMTP_PORT: "465",
    } as never);
    expect(cfg).toMatchObject({
      host: "smtp.example.kz",
      port: 465,
      secure: true,
    });
  });

  it("дефолтный порт 587, secure=false", () => {
    const cfg = readSmtpConfigFromEnv({ SMTP_HOST: "h" } as never);
    expect(cfg).toMatchObject({ port: 587, secure: false });
  });

  it("SMTP_SECURE=true включает TLS", () => {
    const cfg = readSmtpConfigFromEnv({
      SMTP_HOST: "h",
      SMTP_SECURE: "true",
    } as never);
    expect(cfg?.secure).toBe(true);
  });
});

describe("selectProvider", () => {
  it("test-mode возвращает TestModeProvider", () => {
    const p = selectProvider({ EMAIL_TEST_MODE: "true" } as never);
    expect(p).toBeInstanceOf(TestModeProvider);
    expect(p.name).toBe("test");
  });

  it("smtp без конфигурации откатывается на test (worker не падает)", () => {
    const p = selectProvider({} as never);
    expect(p.name).toBe("test");
  });

  it("resend выбирается при наличии ключа", () => {
    const p = selectProvider({ RESEND_API_KEY: "re_123" } as never);
    expect(p.name).toBe("resend");
  });

  it("smtp выбирается при заданном SMTP_HOST", () => {
    const p = selectProvider({ SMTP_HOST: "smtp.example.kz" } as never);
    expect(p.name).toBe("smtp");
  });
});

describe("TestModeProvider.send — no-op (Req 19.29)", () => {
  it("не бросает", async () => {
    const p = new TestModeProvider();
    await expect(
      p.send({ to: "a@b.kz", subject: "s", html: "<p>x</p>", text: "x" }),
    ).resolves.toBeUndefined();
  });
});
