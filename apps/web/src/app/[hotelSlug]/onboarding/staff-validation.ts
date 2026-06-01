/**
 * Hotel PMS — валидация шага STAFF_USERS Onboarding_Wizard (task 9.6,
 * Req 18.13).
 *
 * Чистый модуль без runtime-зависимостей. На шаге приглашается от 0 до 50
 * сотрудников с ролями `RECEPTIONIST | HOUSEKEEPER` по email (RFC 5322,
 * ≤254). Шаг можно пропустить без приглашений (Req 18.13).
 *
 * Полноценная отправка письма-приглашения (EmailOutbox) и страница
 * активации — задачи фазы 10 (10.6–10.8). Здесь создаётся запись
 * Invitation (PENDING, tokenHash + срок действия); enqueue письма
 * подключается в задаче 10.7 поверх этих записей.
 */

import { emailSchema, type Locale } from "@hotel-pms/shared";
import { z } from "zod";

/** Лимит приглашений на шаге онбординга (Req 18.13). */
export const STAFF_INVITE_MAX = 50;

/** Роли, доступные для приглашения на шаге (Req 18.13). */
export const STAFF_INVITE_ROLES = [
  "RECEPTIONIST",
  "HOUSEKEEPER",
] as const satisfies readonly string[];
export type StaffInviteRole = (typeof STAFF_INVITE_ROLES)[number];
export const staffInviteRoleSchema = z.enum(STAFF_INVITE_ROLES);

/**
 * Схема одного приглашения. Email нормализуется (trim + lowercase) до
 * проверки `emailSchema` (RFC 5322 + ≤254), как в `register-tenant`.
 */
export const staffInviteSchema = z.object({
  email: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .pipe(emailSchema),
  role: staffInviteRoleSchema,
});

export type StaffInviteInput = z.infer<typeof staffInviteSchema>;

/** Поля формы приглашения. */
export type StaffInviteField = "email" | "role";

/** Закрытый набор i18n-ключей ошибок шага STAFF_USERS. */
export type StaffInviteErrorKey =
  | "errors.onboarding.staff.emailInvalid"
  | "errors.onboarding.staff.roleInvalid"
  | "errors.onboarding.staff.emailTaken"
  | "errors.onboarding.staff.limitReached"
  | "errors.onboarding.staff.unknown";

export type StaffInviteFieldErrors = Partial<
  Record<StaffInviteField, StaffInviteErrorKey>
>;

/** Резерв на ru (Req 12.13). */
export const STAFF_FALLBACK_LOCALE: Locale = "ru";

const MESSAGES: Readonly<
  Record<StaffInviteErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.onboarding.staff.emailInvalid": {
    ru: "Введите корректный адрес электронной почты длиной до 254 символов.",
    kk: "254 таңбаға дейінгі дұрыс электрондық пошта мекенжайын енгізіңіз.",
    en: "Enter a valid email address up to 254 characters.",
  },
  "errors.onboarding.staff.roleInvalid": {
    ru: "Выберите роль: администратор стойки или горничная.",
    kk: "Рөлді таңдаңыз: қабылдау әкімшісі немесе кезекші.",
    en: "Select a role: receptionist or housekeeper.",
  },
  "errors.onboarding.staff.emailTaken": {
    ru: "Этому адресу уже отправлено приглашение или он уже зарегистрирован в отеле.",
    kk: "Бұл мекенжайға шақыру жіберілген немесе ол қонақүйде тіркелген.",
    en: "This address already has a pending invitation or is already registered in the hotel.",
  },
  "errors.onboarding.staff.limitReached": {
    ru: `Достигнут лимит приглашений на этом шаге (${STAFF_INVITE_MAX}).`,
    kk: `Осы қадамдағы шақыру шегіне жетті (${STAFF_INVITE_MAX}).`,
    en: `The invitation limit for this step has been reached (${STAFF_INVITE_MAX}).`,
  },
  "errors.onboarding.staff.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

export function localizeStaffInviteError(
  key: StaffInviteErrorKey,
  locale: Locale = STAFF_FALLBACK_LOCALE,
): string {
  const entry = MESSAGES[key];
  if (!entry) {
    return MESSAGES["errors.onboarding.staff.unknown"][STAFF_FALLBACK_LOCALE];
  }
  return entry[locale] ?? entry[STAFF_FALLBACK_LOCALE];
}

function errorKeyForField(field: StaffInviteField): StaffInviteErrorKey {
  switch (field) {
    case "email":
      return "errors.onboarding.staff.emailInvalid";
    case "role":
      return "errors.onboarding.staff.roleInvalid";
  }
}

export function fieldErrorsFromZod(error: z.ZodError): StaffInviteFieldErrors {
  const errors: StaffInviteFieldErrors = {};
  const allowed = new Set<StaffInviteField>(["email", "role"]);
  for (const issue of error.issues) {
    const head = issue.path[0];
    if (typeof head !== "string" || !allowed.has(head as StaffInviteField)) {
      continue;
    }
    const field = head as StaffInviteField;
    if (errors[field] !== undefined) {
      continue;
    }
    errors[field] = errorKeyForField(field);
  }
  return errors;
}

/** Извлекает сырые значения формы приглашения из FormData. */
export function rawStaffInviteFromFormData(formData: FormData): {
  email: unknown;
  role: unknown;
} {
  return {
    email: formData.get("email"),
    role: formData.get("role"),
  };
}
