/**
 * Hotel PMS — рендер письма из EmailOutbox в готовое сообщение
 * (task 10.2 интерфейс; React Email шаблоны — task 10.4).
 *
 * `EmailRenderer` принимает тип письма, язык и payload и возвращает
 * `EmailMessage` (subject/html/text). Рендер асинхронный: React Email
 * `render(...)` возвращает Promise.
 *
 * Две реализации:
 *   - `ReactEmailRenderer` — продакшен: HTML-письма из React Email
 *     шаблонов с i18n (`templates.ts`, Req 19.7, 19.8, 19.10, 19.15);
 *   - `PlainTextRenderer`  — лёгкий текстовый fallback для тестов/CI без
 *     тяжёлого React-рендера.
 */

import type { EmailMessage } from "./provider.js";
import { resolveEmailLanguage } from "./messages.js";
import {
  renderBookingConfirmation,
  renderStaffInvitation,
} from "./templates.js";

export type OutboxEmailType = "BOOKING_CONFIRMATION" | "STAFF_INVITATION";
export type OutboxLanguage = "ru" | "kk" | "en";

export interface RenderInput {
  readonly type: OutboxEmailType;
  readonly language: OutboxLanguage;
  readonly recipientEmail: string;
  readonly payload: Record<string, unknown>;
  /** Базовый публичный URL приложения для абсолютных ссылок в письме. */
  readonly baseUrl?: string;
}

export interface EmailRenderer {
  render(input: RenderInput): Promise<EmailMessage>;
}

/** Достаёт строковое поле payload или возвращает fallback. */
function str(
  payload: Record<string, unknown>,
  key: string,
  fallback = "",
): string {
  const v = payload[key];
  if (typeof v === "string") {
    return v;
  }
  if (typeof v === "number") {
    return String(v);
  }
  return fallback;
}

/** Собирает абсолютный URL из baseUrl и пути (path может быть уже абсолютным). */
function absoluteUrl(baseUrl: string | undefined, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const base = (baseUrl ?? process.env.APP_BASE_URL ?? "").replace(/\/+$/, "");
  return base ? `${base}${pathOrUrl}` : pathOrUrl;
}

/**
 * Продакшен-рендер на React Email (task 10.4). Поддерживает оба типа
 * письма; язык нормализуется с резервом на `ru` (Req 19.8).
 */
export class ReactEmailRenderer implements EmailRenderer {
  public async render(input: RenderInput): Promise<EmailMessage> {
    const language = resolveEmailLanguage(input.language);

    if (input.type === "BOOKING_CONFIRMATION") {
      const confirmUrl = absoluteUrl(
        input.baseUrl,
        str(input.payload, "confirmPath"),
      );
      const rendered = await renderBookingConfirmation({
        language,
        confirmUrl,
        datesText: `${str(input.payload, "checkInDate")} — ${str(input.payload, "checkOutDate")}`,
        roomTypeText: str(input.payload, "roomTypeName", "—"),
        totalText: str(
          input.payload,
          "totalText",
          str(input.payload, "total", "—"),
        ),
        hotelContact: str(input.payload, "hotelContact") || undefined,
      });
      return {
        to: input.recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      };
    }

    const acceptUrl = absoluteUrl(
      input.baseUrl,
      str(input.payload, "invitePath"),
    );
    const rendered = await renderStaffInvitation({
      language,
      acceptUrl,
      roleText: str(input.payload, "roleText", str(input.payload, "role", "—")),
      expiresText: str(input.payload, "expiresText", "—"),
    });
    return {
      to: input.recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    };
  }
}

/**
 * Лёгкий текстовый рендер (fallback для тестов/CI). Не тянет React Email.
 */
export class PlainTextRenderer implements EmailRenderer {
  // eslint-disable-next-line @typescript-eslint/require-await
  public async render(input: RenderInput): Promise<EmailMessage> {
    if (input.type === "BOOKING_CONFIRMATION") {
      const confirmPath = str(input.payload, "confirmPath");
      const subject = "Подтверждение бронирования";
      const text = `Спасибо за бронирование. Подтвердите бронь по ссылке: ${confirmPath}`;
      return {
        to: input.recipientEmail,
        subject,
        text,
        html: `<p>${text}</p>`,
      };
    }
    const invitePath = str(input.payload, "invitePath");
    const subject = "Приглашение в систему управления отелем";
    const text = `Вас пригласили присоединиться к отелю. Установите пароль по ссылке: ${invitePath}`;
    return { to: input.recipientEmail, subject, text, html: `<p>${text}</p>` };
  }
}
