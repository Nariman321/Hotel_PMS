/**
 * Hotel PMS — React Email шаблоны писем (task 10.4, Req 19.7, 19.8,
 * 19.10, 19.15).
 *
 * Шаблоны строятся через `React.createElement` (без JSX), чтобы не менять
 * tsconfig воркера и оставаться в plain-TS. Рендер в HTML и текст —
 * `@react-email/render`. Тексты берутся из i18n-каталога (`messages.ts`)
 * с резервом на `ru`.
 *
 * Booking_Confirmation_Email (Req 19.10) содержит кнопку подтверждения со
 * ссылкой confirm (формируется из `baseUrl` + `confirmPath`), даты, тип
 * номера и итог. Staff_Invitation_Email (Req 19.15) содержит ссылку
 * активации и срок действия.
 */

import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import { render } from "@react-email/render";
import { createElement as h, type ReactElement } from "react";

import {
  bookingConfirmationStrings,
  staffInvitationStrings,
  type EmailLanguage,
} from "./messages.js";

const main = { backgroundColor: "#f6f6f6", fontFamily: "Arial, sans-serif" };
const container = {
  backgroundColor: "#ffffff",
  margin: "0 auto",
  padding: "24px",
  maxWidth: "560px",
};
const heading = { fontSize: "20px", fontWeight: 700, margin: "0 0 16px" };
const text = { fontSize: "14px", lineHeight: "22px", color: "#333333" };
const labelText = { ...text, color: "#666666", margin: "12px 0 0" };
const valueText = { ...text, fontWeight: 700, margin: "0" };
const button = {
  backgroundColor: "#1a1a1a",
  color: "#ffffff",
  borderRadius: "6px",
  padding: "12px 20px",
  fontSize: "14px",
  textDecoration: "none",
  display: "inline-block",
  margin: "20px 0",
};
const footer = {
  ...text,
  color: "#999999",
  fontSize: "12px",
  marginTop: "24px",
};

/** Данные Booking_Confirmation_Email. */
export interface BookingConfirmationData {
  readonly language: EmailLanguage;
  readonly confirmUrl: string;
  readonly datesText: string;
  readonly roomTypeText: string;
  readonly totalText: string;
  readonly hotelContact?: string;
}

/** Данные Staff_Invitation_Email. */
export interface StaffInvitationData {
  readonly language: EmailLanguage;
  readonly acceptUrl: string;
  readonly roleText: string;
  readonly expiresText: string;
}

/** Строит React-элемент Booking_Confirmation_Email. */
export function bookingConfirmationElement(
  data: BookingConfirmationData,
): ReactElement {
  const s = bookingConfirmationStrings(data.language);
  return h(
    Html,
    { lang: data.language },
    h(Head, null),
    h(Preview, null, s.preview),
    h(
      Body,
      { style: main },
      h(
        Container,
        { style: container },
        h(Heading, { style: heading }, s.heading),
        h(Text, { style: text }, s.intro),
        h(
          Section,
          null,
          h(Text, { style: labelText }, s.datesLabel),
          h(Text, { style: valueText }, data.datesText),
          h(Text, { style: labelText }, s.roomTypeLabel),
          h(Text, { style: valueText }, data.roomTypeText),
          h(Text, { style: labelText }, s.totalLabel),
          h(Text, { style: valueText }, data.totalText),
        ),
        h(Button, { href: data.confirmUrl, style: button }, s.confirmCta),
        h(Text, { style: text }, s.confirmHint),
        data.hotelContact
          ? h(
              Section,
              null,
              h(Text, { style: labelText }, s.hotelContactLabel),
              h(Text, { style: valueText }, data.hotelContact),
            )
          : null,
        h(Hr, null),
        h(Text, { style: footer }, s.footer),
      ),
    ),
  );
}

/** Строит React-элемент Staff_Invitation_Email. */
export function staffInvitationElement(
  data: StaffInvitationData,
): ReactElement {
  const s = staffInvitationStrings(data.language);
  return h(
    Html,
    { lang: data.language },
    h(Head, null),
    h(Preview, null, s.preview),
    h(
      Body,
      { style: main },
      h(
        Container,
        { style: container },
        h(Heading, { style: heading }, s.heading),
        h(Text, { style: text }, s.intro),
        h(
          Section,
          null,
          h(Text, { style: labelText }, s.roleLabel),
          h(Text, { style: valueText }, data.roleText),
        ),
        h(Button, { href: data.acceptUrl, style: button }, s.acceptCta),
        h(Text, { style: text }, `${s.expiresHint}: ${data.expiresText}`),
        h(Hr, null),
        h(Text, { style: footer }, s.footer),
      ),
    ),
  );
}

/** Отрендеренное письмо (HTML + текстовая версия). */
export interface RenderedEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

/** Рендерит Booking_Confirmation_Email в HTML+текст. */
export async function renderBookingConfirmation(
  data: BookingConfirmationData,
): Promise<RenderedEmail> {
  const element = bookingConfirmationElement(data);
  const html = await render(element);
  const text = await render(element, { plainText: true });
  return {
    subject: bookingConfirmationStrings(data.language).subject,
    html,
    text,
  };
}

/** Рендерит Staff_Invitation_Email в HTML+текст. */
export async function renderStaffInvitation(
  data: StaffInvitationData,
): Promise<RenderedEmail> {
  const element = staffInvitationElement(data);
  const html = await render(element);
  const text = await render(element, { plainText: true });
  return {
    subject: staffInvitationStrings(data.language).subject,
    html,
    text,
  };
}
