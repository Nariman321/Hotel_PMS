/**
 * Hotel PMS — Onboarding_Wizard модель шагов и логика Setup_Progress
 * (task 9.1, Req 18.1, 18.3, 18.4, 18.14, 18.15).
 *
 * Чистый модуль без зависимостей на Next.js/Prisma — вся логика «какой
 * шаг показывать», «открывать ли визард автоматически», «завершён ли
 * онбординг» сосредоточена здесь и покрыта unit-тестами (`steps.test.ts`).
 * Server Component страницы и dashboard лишь подставляют флаги тенанта.
 *
 * Шаги (Req 18.1) в строгом порядке (Req 18.3):
 *   HOTEL_PROFILE → ROOM_TYPES → ROOMS → BASE_RATE_PLAN → STAFF_USERS
 *
 * Каждый шаг соответствует булеву флагу Setup_Progress на `Tenant`:
 *   HOTEL_PROFILE  → setupHotelProfile
 *   ROOM_TYPES     → setupRoomTypes
 *   ROOMS          → setupRooms
 *   BASE_RATE_PLAN → setupBaseRatePlan
 *   STAFF_USERS    → setupStaffUsers
 *
 * STAFF_USERS — необязательный шаг (Req 18.13): его можно пропустить, и
 * он НЕ входит в условие завершённости онбординга. «Обязательные» для
 * завершения — первые четыре (Req 18.4, 18.15).
 */

/** Ключи шагов визарда в порядке прохождения (Req 18.1, 18.3). */
export const ONBOARDING_STEP_KEYS = [
  "HOTEL_PROFILE",
  "ROOM_TYPES",
  "ROOMS",
  "BASE_RATE_PLAN",
  "STAFF_USERS",
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEP_KEYS)[number];

/**
 * Четыре «обязательных» шага, формирующих условие завершённости
 * онбординга (Req 18.4, 18.15). STAFF_USERS сюда не входит.
 */
export const REQUIRED_STEP_KEYS = [
  "HOTEL_PROFILE",
  "ROOM_TYPES",
  "ROOMS",
  "BASE_RATE_PLAN",
] as const satisfies readonly OnboardingStepKey[];

/**
 * Состояние Setup_Progress тенанта — пять булевых флагов (Req 18.1).
 * Ключи совпадают с `OnboardingStepKey`, чтобы маппинг шаг↔флаг был
 * прямым и без таблиц перекодировки.
 */
export type SetupProgress = Readonly<Record<OnboardingStepKey, boolean>>;

/** Метаданные шага для отрисовки (лейблы — ru, см. i18n-комментарий ниже). */
export interface OnboardingStepMeta {
  readonly key: OnboardingStepKey;
  /** Порядковый номер шага (1-based) для UI. */
  readonly order: number;
  /** Короткий заголовок шага. */
  readonly title: string;
  /** Подзаголовок/описание задачи шага. */
  readonly description: string;
  /** Необязательный шаг (можно пропустить) — только STAFF_USERS. */
  readonly optional: boolean;
}

/**
 * Лейблы на ru — это согласуется с текущим состоянием i18n проекта
 * (полноценный next-intl приходит в task 12.8; ср. `tenant-nav.tsx`,
 * `register-tenant-form.tsx`). После 12.8 заменяются на `useTranslations`.
 */
export const ONBOARDING_STEPS: readonly OnboardingStepMeta[] = [
  {
    key: "HOTEL_PROFILE",
    order: 1,
    title: "Профиль отеля",
    description: "Название, часовой пояс, язык по умолчанию и валюта.",
    optional: false,
  },
  {
    key: "ROOM_TYPES",
    order: 2,
    title: "Категории номеров",
    description: "Хотя бы одна категория (Room_Type) с базовыми атрибутами.",
    optional: false,
  },
  {
    key: "ROOMS",
    order: 3,
    title: "Номера",
    description: "Массовое создание номерного фонда по диапазону.",
    optional: false,
  },
  {
    key: "BASE_RATE_PLAN",
    order: 4,
    title: "Базовый тариф",
    description: "Цена за ночь на период не менее 365 дней.",
    optional: false,
  },
  {
    key: "STAFF_USERS",
    order: 5,
    title: "Сотрудники",
    description: "Приглашение администраторов и горничных (можно пропустить).",
    optional: true,
  },
];

/** Карта `key → meta` для быстрого доступа из UI. */
export const ONBOARDING_STEP_BY_KEY: ReadonlyMap<
  OnboardingStepKey,
  OnboardingStepMeta
> = new Map(ONBOARDING_STEPS.map((s) => [s.key, s]));

/** Type guard: является ли произвольная строка валидным ключом шага. */
export function isOnboardingStepKey(
  value: string | null | undefined,
): value is OnboardingStepKey {
  return (
    typeof value === "string" &&
    (ONBOARDING_STEP_KEYS as readonly string[]).includes(value)
  );
}

/**
 * Онбординг считается завершённым, когда все ЧЕТЫРЕ обязательных флага
 * равны `true` (Req 18.15). STAFF_USERS на завершённость не влияет.
 */
export function isOnboardingComplete(progress: SetupProgress): boolean {
  return REQUIRED_STEP_KEYS.every((key) => progress[key] === true);
}

/**
 * Визард открывается автоматически при входе HOTEL_OWNER, только когда
 * ВСЕ четыре обязательных флага равны `false` (Req 18.3) — то есть на
 * полностью свежем тенанте сразу после регистрации (Req 18.2).
 */
export function shouldAutoOpenWizard(progress: SetupProgress): boolean {
  return REQUIRED_STEP_KEYS.every((key) => progress[key] === false);
}

/**
 * Повторный вход в визард с дашборда доступен, пока хотя бы один из
 * четырёх обязательных флагов равен `false` (Req 18.4) — эквивалентно
 * «онбординг ещё не завершён».
 */
export function canReenterWizard(progress: SetupProgress): boolean {
  return !isOnboardingComplete(progress);
}

/**
 * Индекс первого незавершённого шага в порядке `ONBOARDING_STEP_KEYS`.
 * Если завершены все пять флагов — возвращает длину массива (за концом).
 */
export function firstIncompleteStepIndex(progress: SetupProgress): number {
  const idx = ONBOARDING_STEP_KEYS.findIndex((key) => progress[key] !== true);
  return idx === -1 ? ONBOARDING_STEP_KEYS.length : idx;
}

/**
 * Первый незавершённый шаг (Req 18.14: после завершения шага визард
 * переходит к следующему незавершённому). `null`, если завершены все
 * пять флагов (включая необязательный STAFF_USERS).
 */
export function firstIncompleteStep(
  progress: SetupProgress,
): OnboardingStepKey | null {
  const idx = firstIncompleteStepIndex(progress);
  return idx < ONBOARDING_STEP_KEYS.length ? ONBOARDING_STEP_KEYS[idx] : null;
}

/**
 * Шаг «достижим» для просмотра/редактирования, если он либо уже завершён
 * (его можно пересмотреть), либо является текущим первым незавершённым
 * шагом. Будущие незавершённые шаги заблокированы — пользователь не
 * может перепрыгнуть последовательность (Req 18.3).
 */
export function isStepReachable(
  progress: SetupProgress,
  key: OnboardingStepKey,
): boolean {
  if (progress[key] === true) {
    return true;
  }
  const stepIndex = ONBOARDING_STEP_KEYS.indexOf(key);
  return stepIndex === firstIncompleteStepIndex(progress);
}

/**
 * Разрешает шаг для отображения на странице визарда.
 *
 *   - `requested` (из `?step=`) используется, только если он валиден и
 *     достижим (`isStepReachable`).
 *   - иначе берётся первый незавершённый шаг (точка, куда визард должен
 *     «приземлить» пользователя, Req 18.14).
 *   - если завершены все пять флагов — показываем последний шаг
 *     (STAFF_USERS), чтобы страница оставалась осмысленной; экран
 *     завершения рендерится отдельно по `isOnboardingComplete`.
 */
export function resolveCurrentStep(
  progress: SetupProgress,
  requested: string | null | undefined,
): OnboardingStepKey {
  if (isOnboardingStepKey(requested) && isStepReachable(progress, requested)) {
    return requested;
  }
  return (
    firstIncompleteStep(progress) ??
    ONBOARDING_STEP_KEYS[ONBOARDING_STEP_KEYS.length - 1]
  );
}

/** Статус шага для отрисовки рейла прогресса. */
export type OnboardingStepStatus = "done" | "current" | "locked";

/**
 * Статус шага относительно текущего отображаемого шага:
 *   - `done`    — флаг завершён;
 *   - `current` — отображаемый сейчас шаг (даже если не завершён);
 *   - `locked`  — незавершённый будущий шаг, недоступный для перехода.
 */
export function stepStatus(
  progress: SetupProgress,
  key: OnboardingStepKey,
  current: OnboardingStepKey,
): OnboardingStepStatus {
  if (progress[key] === true) {
    return "done";
  }
  if (key === current) {
    return "current";
  }
  return "locked";
}

/** Число завершённых обязательных шагов (для индикатора «N из 4»). */
export function completedRequiredCount(progress: SetupProgress): number {
  return REQUIRED_STEP_KEYS.filter((key) => progress[key] === true).length;
}

/**
 * Решает, показывать ли экран завершения визарда вместо шага (task 9.7,
 * Req 18.14, 18.15).
 *
 * Экран завершения показывается, когда обязательная часть онбординга
 * завершена (4 обязательных флага = true), КРОМЕ случая, когда
 * пользователь активно зашёл на необязательный шаг STAFF_USERS, который
 * ещё не выполнен (`?step=STAFF_USERS`). Это разрешает поток
 * BASE_RATE_PLAN → STAFF_USERS (Req 18.14: переход к следующему шагу),
 * но при «свежем» входе с завершёнными обязательными шагами уводит на
 * экран завершения → дашборд (task 9.7: «автоматический выход в дашборд
 * при завершении 4 обязательных флагов»).
 */
export function shouldShowCompletionScreen(
  progress: SetupProgress,
  requestedStep: string | null | undefined,
): boolean {
  if (!isOnboardingComplete(progress)) {
    return false;
  }
  const activeOptionalStaffStep =
    requestedStep === "STAFF_USERS" && progress.STAFF_USERS !== true;
  return !activeOptionalStaffStep;
}
