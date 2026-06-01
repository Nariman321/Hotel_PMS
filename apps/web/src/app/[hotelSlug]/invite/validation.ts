/**
 * Hotel PMS — валидация активации приглашения (task 10.8, Req 19.16,
 * 19.17, 19.18, Req 2.1).
 *
 * Чистый модуль без runtime-зависимостей. Форма активации принимает ФИО
 * (1–200, как `User.fullName`) и пароль 8–128 (Req 2.1). Локаль письма
 * приглашения определяет язык сообщений активации (Req 19.18 — «на языке
 * Invitation_Token»).
 */

import { type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/** Длина пароля (Req 2.1). */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Длина ФИО (`User.fullName` VarChar(200)). */
export const FULL_NAME_MIN = 1;
export const FULL_NAME_MAX = 200;

export const activateInvitationSchema = z.object({
  fullName: z.string().trim().min(FULL_NAME_MIN).max(FULL_NAME_MAX),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});

export type ActivateInvitationInput = z.infer<typeof activateInvitationSchema>;

export type ActivateInvitationField = "fullName" | "password";

export type ActivateInvitationErrorKey =
  | "errors.activate.fullNameInvalid"
  | "errors.activate.passwordInvalid"
  | "errors.activate.invalidToken"
  | "errors.activate.unknown";

export type ActivateInvitationFieldErrors = Partial<
  Record<ActivateInvitationField, ActivateInvitationErrorKey>
>;

export const ACTIVATE_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<ActivateInvitationErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.activate.fullNameInvalid": {
    ru: `Введите имя длиной от ${FULL_NAME_MIN} до ${FULL_NAME_MAX} символов.`,
    kk: `Атыңызды ${FULL_NAME_MIN}–${FULL_NAME_MAX} таңба аралығында енгізіңіз.`,
    en: `Enter a name between ${FULL_NAME_MIN} and ${FULL_NAME_MAX} characters.`,
  },
  "errors.activate.passwordInvalid": {
    ru: `Пароль должен содержать от ${PASSWORD_MIN} до ${PASSWORD_MAX} символов.`,
    kk: `Құпия сөз ${PASSWORD_MIN}–${PASSWORD_MAX} таңбадан тұруы керек.`,
    en: `Password must contain between ${PASSWORD_MIN} and ${PASSWORD_MAX} characters.`,
  },
  "errors.activate.invalidToken": {
    ru: "Приглашение недействительно или срок его действия истёк. Запросите у владельца отеля новое приглашение.",
    kk: "Шақыру жарамсыз немесе мерзімі өтіп кеткен. Қонақүй иесінен жаңа шақыру сұраңыз.",
    en: "The invitation is invalid or has expired. Please ask the hotel owner for a new invitation.",
  },
  "errors.activate.unknown": {
    ru: "Не удалось активировать учётную запись. Попробуйте позже.",
    kk: "Тіркелгіні белсендіру мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not activate the account. Please try again later.",
  },
};

export function localizeActivateError(
  key: ActivateInvitationErrorKey,
  locale: Locale = ACTIVATE_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.activate.unknown"][ACTIVATE_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[ACTIVATE_FALLBACK_LOCALE];
}

function errorKeyForField(
  field: ActivateInvitationField,
): ActivateInvitationErrorKey {
  switch (field) {
    case "fullName":
      return "errors.activate.fullNameInvalid";
    case "password":
      return "errors.activate.passwordInvalid";
  }
}

export function fieldErrorsFromZod(
  error: z.ZodError,
): ActivateInvitationFieldErrors {
  const errors: ActivateInvitationFieldErrors = {};
  const allowed = new Set<ActivateInvitationField>(["fullName", "password"]);
  for (const issue of error.issues) {
    const head = issue.path[0];
    if (
      typeof head !== "string" ||
      !allowed.has(head as ActivateInvitationField)
    ) {
      continue;
    }
    const field = head as ActivateInvitationField;
    if (errors[field] !== undefined) {
      continue;
    }
    errors[field] = errorKeyForField(field);
  }
  return errors;
}
