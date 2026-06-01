/**
 * Hotel PMS — валидация приглашения сотрудника вне онбординга (task 10.7,
 * Req 19.12, 19.13, 19.14).
 *
 * Чистый модуль без runtime-зависимостей. Используется Server Action
 * `inviteStaff` и его UI. Правила совпадают с онбордингом (email RFC 5322
 * ≤254, роль RECEPTIONIST | HOUSEKEEPER), но набор i18n-ключей свой.
 */

import { emailSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/** Роли для приглашения (Req 19.12). */
export const INVITE_ROLES = [
  "RECEPTIONIST",
  "HOUSEKEEPER",
] as const satisfies readonly string[];
export type InviteRole = (typeof INVITE_ROLES)[number];
export const inviteRoleSchema = z.enum(INVITE_ROLES);

export const inviteStaffSchema = z.object({
  email: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .pipe(emailSchema),
  role: inviteRoleSchema,
});

export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;

export type InviteStaffField = "email" | "role";

export type InviteStaffErrorKey =
  | "errors.invite.emailInvalid"
  | "errors.invite.roleInvalid"
  | "errors.invite.emailTaken"
  | "errors.invite.rateLimited"
  | "errors.invite.unknown";

export type InviteStaffFieldErrors = Partial<
  Record<InviteStaffField, InviteStaffErrorKey>
>;

export const INVITE_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<InviteStaffErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.invite.emailInvalid": {
    ru: "Введите корректный адрес электронной почты длиной до 254 символов.",
    kk: "254 таңбаға дейінгі дұрыс электрондық пошта мекенжайын енгізіңіз.",
    en: "Enter a valid email address up to 254 characters.",
  },
  "errors.invite.roleInvalid": {
    ru: "Выберите роль: администратор стойки или горничная.",
    kk: "Рөлді таңдаңыз: қабылдау әкімшісі немесе кезекші.",
    en: "Select a role: receptionist or housekeeper.",
  },
  "errors.invite.emailTaken": {
    ru: "Этому адресу уже отправлено приглашение или он уже зарегистрирован в отеле.",
    kk: "Бұл мекенжайға шақыру жіберілген немесе ол қонақүйде тіркелген.",
    en: "This address already has a pending invitation or is already registered in the hotel.",
  },
  "errors.invite.rateLimited": {
    ru: "Превышен лимит приглашений за последние 24 часа. Попробуйте позже.",
    kk: "Соңғы 24 сағаттағы шақыру шегінен асып кеттіңіз. Кейінірек қайталаңыз.",
    en: "Invitation limit for the last 24 hours exceeded. Try again later.",
  },
  "errors.invite.unknown": {
    ru: "Не удалось отправить приглашение. Попробуйте позже.",
    kk: "Шақыруды жіберу мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not send the invitation. Please try again later.",
  },
};

export function localizeInviteStaffError(
  key: InviteStaffErrorKey,
  locale: Locale = INVITE_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.invite.unknown"][INVITE_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[INVITE_FALLBACK_LOCALE];
}

function errorKeyForField(field: InviteStaffField): InviteStaffErrorKey {
  switch (field) {
    case "email":
      return "errors.invite.emailInvalid";
    case "role":
      return "errors.invite.roleInvalid";
  }
}

export function fieldErrorsFromZod(error: z.ZodError): InviteStaffFieldErrors {
  const errors: InviteStaffFieldErrors = {};
  const allowed = new Set<InviteStaffField>(["email", "role"]);
  for (const issue of error.issues) {
    const head = issue.path[0];
    if (typeof head !== "string" || !allowed.has(head as InviteStaffField)) {
      continue;
    }
    const field = head as InviteStaffField;
    if (errors[field] !== undefined) {
      continue;
    }
    errors[field] = errorKeyForField(field);
  }
  return errors;
}

export function rawInviteStaffFromFormData(formData: FormData): {
  email: unknown;
  role: unknown;
} {
  return { email: formData.get("email"), role: formData.get("role") };
}
