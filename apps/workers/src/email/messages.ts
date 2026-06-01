/**
 * Hotel PMS — i18n-сообщения для писем (task 10.4, Req 19.7, 19.8, 19.10,
 * 19.15).
 *
 * Тексты Booking_Confirmation_Email и Staff_Invitation_Email на `ru/kk/en`
 * с резервом на `ru` (Req 19.8). Чистый модуль без зависимостей —
 * тестируется отдельно. Сами шаблоны (React Email) берут строки отсюда,
 * подставляя данные брони/приглашения.
 */

export type EmailLanguage = "ru" | "kk" | "en";

/** Резервный язык писем (Req 19.8). */
export const EMAIL_FALLBACK_LANGUAGE: EmailLanguage = "ru";

/** Нормализует вход к поддерживаемому языку, иначе резерв на `ru`. */
export function resolveEmailLanguage(
  value: string | null | undefined,
): EmailLanguage {
  if (value === "ru" || value === "kk" || value === "en") {
    return value;
  }
  return EMAIL_FALLBACK_LANGUAGE;
}

/** Строки Booking_Confirmation_Email. */
export interface BookingConfirmationStrings {
  readonly subject: string;
  readonly preview: string;
  readonly heading: string;
  readonly intro: string;
  readonly datesLabel: string;
  readonly roomTypeLabel: string;
  readonly totalLabel: string;
  readonly confirmCta: string;
  readonly confirmHint: string;
  readonly hotelContactLabel: string;
  readonly footer: string;
}

/** Строки Staff_Invitation_Email. */
export interface StaffInvitationStrings {
  readonly subject: string;
  readonly preview: string;
  readonly heading: string;
  readonly intro: string;
  readonly roleLabel: string;
  readonly acceptCta: string;
  readonly expiresHint: string;
  readonly footer: string;
}

const BOOKING_CONFIRMATION: Record<EmailLanguage, BookingConfirmationStrings> =
  {
    ru: {
      subject: "Подтвердите бронирование",
      preview: "Подтвердите ваше бронирование",
      heading: "Спасибо за бронирование!",
      intro: "Чтобы завершить бронирование, подтвердите его по кнопке ниже.",
      datesLabel: "Даты проживания",
      roomTypeLabel: "Категория номера",
      totalLabel: "Итого",
      confirmCta: "Подтвердить бронирование",
      confirmHint: "Ссылка действительна ограниченное время.",
      hotelContactLabel: "Контакты отеля",
      footer: "Если вы не бронировали номер, просто проигнорируйте это письмо.",
    },
    kk: {
      subject: "Брондауды растаңыз",
      preview: "Брондауыңызды растаңыз",
      heading: "Брондағаныңыз үшін рахмет!",
      intro: "Брондауды аяқтау үшін төмендегі түймемен растаңыз.",
      datesLabel: "Тұру күндері",
      roomTypeLabel: "Бөлме санаты",
      totalLabel: "Жиыны",
      confirmCta: "Брондауды растау",
      confirmHint: "Сілтеме шектеулі уақыт жарамды.",
      hotelContactLabel: "Қонақүй байланыстары",
      footer: "Егер сіз бөлме брондамасаңыз, бұл хатты елемеңіз.",
    },
    en: {
      subject: "Confirm your booking",
      preview: "Confirm your booking",
      heading: "Thank you for your booking!",
      intro: "To complete your booking, confirm it using the button below.",
      datesLabel: "Stay dates",
      roomTypeLabel: "Room type",
      totalLabel: "Total",
      confirmCta: "Confirm booking",
      confirmHint: "The link is valid for a limited time.",
      hotelContactLabel: "Hotel contacts",
      footer: "If you did not make this booking, please ignore this email.",
    },
  };

const STAFF_INVITATION: Record<EmailLanguage, StaffInvitationStrings> = {
  ru: {
    subject: "Приглашение в систему управления отелем",
    preview: "Вас пригласили присоединиться к отелю",
    heading: "Вас пригласили в Hotel PMS",
    intro:
      "Вас пригласили присоединиться к команде отеля. Установите пароль, чтобы активировать учётную запись.",
    roleLabel: "Роль",
    acceptCta: "Принять приглашение",
    expiresHint: "Приглашение действительно до",
    footer: "Если вы не ожидали это приглашение, просто проигнорируйте письмо.",
  },
  kk: {
    subject: "Қонақүйді басқару жүйесіне шақыру",
    preview: "Сізді қонақүйге қосылуға шақырды",
    heading: "Сізді Hotel PMS-ке шақырды",
    intro:
      "Сізді қонақүй командасына қосылуға шақырды. Тіркелгіні белсендіру үшін құпия сөз орнатыңыз.",
    roleLabel: "Рөл",
    acceptCta: "Шақыруды қабылдау",
    expiresHint: "Шақыру жарамды",
    footer: "Егер бұл шақыруды күтпеген болсаңыз, хатты елемеңіз.",
  },
  en: {
    subject: "Invitation to the hotel management system",
    preview: "You have been invited to join the hotel",
    heading: "You have been invited to Hotel PMS",
    intro:
      "You have been invited to join the hotel team. Set a password to activate your account.",
    roleLabel: "Role",
    acceptCta: "Accept invitation",
    expiresHint: "Invitation valid until",
    footer: "If you did not expect this invitation, simply ignore this email.",
  },
};

/** Строки Booking_Confirmation_Email на языке (резерв на ru). */
export function bookingConfirmationStrings(
  language: EmailLanguage,
): BookingConfirmationStrings {
  return (
    BOOKING_CONFIRMATION[language] ??
    BOOKING_CONFIRMATION[EMAIL_FALLBACK_LANGUAGE]
  );
}

/** Строки Staff_Invitation_Email на языке (резерв на ru). */
export function staffInvitationStrings(
  language: EmailLanguage,
): StaffInvitationStrings {
  return (
    STAFF_INVITATION[language] ?? STAFF_INVITATION[EMAIL_FALLBACK_LANGUAGE]
  );
}
