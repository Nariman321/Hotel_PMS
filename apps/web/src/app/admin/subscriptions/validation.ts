/**
 * Hotel PMS — validation, error keys, и резерв i18n для Server Actions
 * Subscription_Plan (task 3.7).
 *
 * Чистый модуль БЕЗ runtime-зависимостей на Next.js, Prisma, NextAuth и
 * `server-only`: импортируется одинаково корректно из Server Actions
 * (`actions.ts`), будущего UI (`subscriptions-manager.tsx`) и
 * vitest-тестов в обычном Node-окружении.
 *
 * Покрываемые требования:
 *   - Req 11.4 — атрибуты Subscription_Plan:
 *                * `name`            — 2..60 символов;
 *                * `userLimit`       — целое 1..10000;
 *                * `roomLimit`       — целое 1..10000;
 *                * `monthlyPriceKzt` — целое 0..9 999 999 (тенге).
 *   - Req 11.6 — SUPER_ADMIN назначает план тенанту (assign-схема ниже).
 *   - Req 12.13 — fallback на ru для отсутствующих переводов.
 *
 * Локализация. Полноценный next-intl приходит в task 12.8; до тех пор
 * держим резервную таблицу `SUBSCRIPTION_PLAN_MESSAGES` — ключи
 * совпадают с теми, что попадут в `messages/{ru,kk,en}.json`.
 */

import { type Locale } from "@hotel-pms/shared";
import { z } from "zod";

// =========================================================================
// Constraints (Req 11.4)
// =========================================================================

export const PLAN_NAME_MIN = 2;
export const PLAN_NAME_MAX = 60;

export const PLAN_USER_LIMIT_MIN = 1;
export const PLAN_USER_LIMIT_MAX = 10_000;

export const PLAN_ROOM_LIMIT_MIN = 1;
export const PLAN_ROOM_LIMIT_MAX = 10_000;

export const PLAN_PRICE_MIN = 0;
export const PLAN_PRICE_MAX = 9_999_999;

/**
 * Запрещённые символы в `name`: ASCII control chars (U+0000..U+001F) и
 * DEL (U+007F). Алфавит за пределами этого диапазона разрешён —
 * план может называться на любом языке.
 */
export const NO_CONTROL_CHARS_REGEX = /^[^\u0000-\u001F\u007F]+$/u;

// =========================================================================
// Primitive zod schemas
// =========================================================================

/** `SubscriptionPlan.name` — 2..60 символов после trim, без control chars. */
export const planNameSchema = z
  .string()
  .trim()
  .min(PLAN_NAME_MIN)
  .max(PLAN_NAME_MAX)
  .regex(NO_CONTROL_CHARS_REGEX);

/** Целочисленный лимит в диапазоне [min, max]. */
function intInRange(min: number, max: number) {
  return z.number().int().min(min).max(max);
}

export const planUserLimitSchema = intInRange(
  PLAN_USER_LIMIT_MIN,
  PLAN_USER_LIMIT_MAX,
);
export const planRoomLimitSchema = intInRange(
  PLAN_ROOM_LIMIT_MIN,
  PLAN_ROOM_LIMIT_MAX,
);
export const planPriceSchema = intInRange(PLAN_PRICE_MIN, PLAN_PRICE_MAX);

// =========================================================================
// Composite schemas
// =========================================================================

const planBaseShape = z.object({
  name: planNameSchema,
  userLimit: planUserLimitSchema,
  roomLimit: planRoomLimitSchema,
  monthlyPriceKzt: planPriceSchema,
  isActive: z.boolean(),
});

export const createSubscriptionPlanSchema = planBaseShape;
export type CreateSubscriptionPlanInput = z.infer<
  typeof createSubscriptionPlanSchema
>;

export const updateSubscriptionPlanSchema = planBaseShape.extend({
  id: z.string().uuid(),
});
export type UpdateSubscriptionPlanInput = z.infer<
  typeof updateSubscriptionPlanSchema
>;

/**
 * Assign-схема (Req 11.6): назначить план тенанту. Оба идентификатора —
 * UUID. Проверка существования/активности плана и тенанта — в Server
 * Action (требует БД).
 */
export const assignPlanSchema = z.object({
  tenantId: z.string().uuid(),
  subscriptionPlanId: z.string().uuid(),
});
export type AssignPlanInput = z.infer<typeof assignPlanSchema>;

// =========================================================================
// Field error mapping
// =========================================================================

/** Поля формы плана. Закрытое перечисление. */
export type SubscriptionPlanField =
  | "name"
  | "userLimit"
  | "roomLimit"
  | "monthlyPriceKzt";

/** Поля формы назначения плана. */
export type AssignPlanField = "tenantId" | "subscriptionPlanId";

/** Закрытый набор i18n-ключей ошибок Subscription_Plan (Req 11.4, 12.13). */
export type SubscriptionPlanErrorKey =
  | "errors.subscriptionPlan.nameInvalid"
  | "errors.subscriptionPlan.userLimitInvalid"
  | "errors.subscriptionPlan.roomLimitInvalid"
  | "errors.subscriptionPlan.priceInvalid"
  | "errors.subscriptionPlan.notFound"
  | "errors.subscriptionPlan.tenantNotFound"
  | "errors.subscriptionPlan.planInactive"
  | "errors.subscriptionPlan.unknown";

export type SubscriptionPlanFieldErrors = Partial<
  Record<SubscriptionPlanField, SubscriptionPlanErrorKey>
>;

export type AssignPlanFieldErrors = Partial<
  Record<AssignPlanField, SubscriptionPlanErrorKey>
>;

/** Резерв на ru для отсутствующих переводов (Req 12.13). */
export const SUBSCRIPTION_PLAN_FALLBACK_LOCALE: Locale = "ru";

const SUBSCRIPTION_PLAN_MESSAGES: Readonly<
  Record<SubscriptionPlanErrorKey, Readonly<Record<Locale, string>>>
> = {
  "errors.subscriptionPlan.nameInvalid": {
    ru: `Введите название плана от ${PLAN_NAME_MIN} до ${PLAN_NAME_MAX} символов без управляющих символов.`,
    kk: `Жоспар атауын ${PLAN_NAME_MIN}–${PLAN_NAME_MAX} таңба аралығында, басқару таңбаларынсыз енгізіңіз.`,
    en: `Enter a plan name between ${PLAN_NAME_MIN} and ${PLAN_NAME_MAX} characters without control characters.`,
  },
  "errors.subscriptionPlan.userLimitInvalid": {
    ru: `Лимит пользователей должен быть целым числом от ${PLAN_USER_LIMIT_MIN} до ${PLAN_USER_LIMIT_MAX}.`,
    kk: `Пайдаланушылар шегі ${PLAN_USER_LIMIT_MIN}–${PLAN_USER_LIMIT_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `User limit must be an integer between ${PLAN_USER_LIMIT_MIN} and ${PLAN_USER_LIMIT_MAX}.`,
  },
  "errors.subscriptionPlan.roomLimitInvalid": {
    ru: `Лимит номеров должен быть целым числом от ${PLAN_ROOM_LIMIT_MIN} до ${PLAN_ROOM_LIMIT_MAX}.`,
    kk: `Бөлмелер шегі ${PLAN_ROOM_LIMIT_MIN}–${PLAN_ROOM_LIMIT_MAX} аралығындағы бүтін сан болуы керек.`,
    en: `Room limit must be an integer between ${PLAN_ROOM_LIMIT_MIN} and ${PLAN_ROOM_LIMIT_MAX}.`,
  },
  "errors.subscriptionPlan.priceInvalid": {
    ru: `Ежемесячная стоимость должна быть целым числом тенге от ${PLAN_PRICE_MIN} до ${PLAN_PRICE_MAX}.`,
    kk: `Айлық құны ${PLAN_PRICE_MIN}–${PLAN_PRICE_MAX} аралығындағы бүтін теңге саны болуы керек.`,
    en: `Monthly price must be an integer in tenge between ${PLAN_PRICE_MIN} and ${PLAN_PRICE_MAX}.`,
  },
  "errors.subscriptionPlan.notFound": {
    ru: "План не найден.",
    kk: "Жоспар табылмады.",
    en: "Subscription plan not found.",
  },
  "errors.subscriptionPlan.tenantNotFound": {
    ru: "Тенант не найден.",
    kk: "Тенант табылмады.",
    en: "Tenant not found.",
  },
  "errors.subscriptionPlan.planInactive": {
    ru: "Нельзя назначить неактивный план. Активируйте план или выберите другой.",
    kk: "Белсенді емес жоспарды тағайындау мүмкін емес. Жоспарды белсендіріңіз немесе басқасын таңдаңыз.",
    en: "Cannot assign an inactive plan. Activate the plan or choose another one.",
  },
  "errors.subscriptionPlan.unknown": {
    ru: "Не удалось выполнить операцию. Попробуйте позже.",
    kk: "Әрекетті орындау мүмкін болмады. Кейінірек қайталап көріңіз.",
    en: "Could not complete the operation. Please try again later.",
  },
};

/**
 * Локализует ключ ошибки Subscription_Plan. Неизвестный ключ или язык
 * падают в резерв на ru (Req 12.13). Сам ключ как «raw» наружу не отдаём.
 */
export function localizeSubscriptionPlanError(
  key: SubscriptionPlanErrorKey,
  locale: Locale = SUBSCRIPTION_PLAN_FALLBACK_LOCALE,
): string {
  const entry = SUBSCRIPTION_PLAN_MESSAGES[key];
  if (!entry) {
    return SUBSCRIPTION_PLAN_MESSAGES["errors.subscriptionPlan.unknown"][
      SUBSCRIPTION_PLAN_FALLBACK_LOCALE
    ];
  }
  return entry[locale] ?? entry[SUBSCRIPTION_PLAN_FALLBACK_LOCALE];
}

/** Сопоставление путей zod-issue → пар (`field`, `key`) для формы плана. */
function pathToFieldAndKey(
  path: ReadonlyArray<string | number>,
): { field: SubscriptionPlanField; key: SubscriptionPlanErrorKey } | null {
  const head = path[0];
  if (head === "name") {
    return { field: "name", key: "errors.subscriptionPlan.nameInvalid" };
  }
  if (head === "userLimit") {
    return {
      field: "userLimit",
      key: "errors.subscriptionPlan.userLimitInvalid",
    };
  }
  if (head === "roomLimit") {
    return {
      field: "roomLimit",
      key: "errors.subscriptionPlan.roomLimitInvalid",
    };
  }
  if (head === "monthlyPriceKzt") {
    return {
      field: "monthlyPriceKzt",
      key: "errors.subscriptionPlan.priceInvalid",
    };
  }
  return null;
}

/**
 * Преобразует `ZodError` в `SubscriptionPlanFieldErrors`. Повторные
 * issue по одному полю схлопываются в одну запись (первый wins).
 */
export function fieldErrorsFromZod(
  error: z.ZodError,
): SubscriptionPlanFieldErrors {
  const errors: SubscriptionPlanFieldErrors = {};
  for (const issue of error.issues) {
    const mapped = pathToFieldAndKey(issue.path);
    if (!mapped) {
      continue;
    }
    if (errors[mapped.field] !== undefined) {
      continue;
    }
    errors[mapped.field] = mapped.key;
  }
  return errors;
}

// =========================================================================
// FormData adapters
// =========================================================================

export interface RawSubscriptionPlanInput {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly userLimit?: unknown;
  readonly roomLimit?: unknown;
  readonly monthlyPriceKzt?: unknown;
  readonly isActive?: unknown;
}

/**
 * Приводит «сырой» вход формы к структуре под schema. Числовые поля
 * приходят строками из FormData → конвертируем в число (пустая/
 * нечисловая строка → NaN, чтобы zod выдал понятный *Invalid, а не
 * «Expected number, received string»). `isActive` — чекбокс: значение
 * `"on"`/`"true"`/`true` трактуется как `true`, всё прочее — `false`.
 */
export function shapeSubscriptionPlanInput(raw: RawSubscriptionPlanInput): {
  name: unknown;
  userLimit: unknown;
  roomLimit: unknown;
  monthlyPriceKzt: unknown;
  isActive: boolean;
} {
  const toNumber = (v: unknown): unknown => {
    if (typeof v === "string") {
      const trimmed = v.trim();
      return trimmed === "" ? Number.NaN : Number(trimmed);
    }
    return v;
  };

  const isActive =
    raw.isActive === true ||
    raw.isActive === "on" ||
    raw.isActive === "true" ||
    raw.isActive === "1";

  return {
    name: raw.name,
    userLimit: toNumber(raw.userLimit),
    roomLimit: toNumber(raw.roomLimit),
    monthlyPriceKzt: toNumber(raw.monthlyPriceKzt),
    isActive,
  };
}

function fieldFromFormData(form: FormData, name: string): string | undefined {
  const raw = form.get(name);
  if (raw === null) {
    return undefined;
  }
  return typeof raw === "string" ? raw : undefined;
}

/** Парсит FormData в `RawSubscriptionPlanInput`. */
export function rawSubscriptionPlanFromFormData(
  form: FormData,
): RawSubscriptionPlanInput {
  return {
    id: fieldFromFormData(form, "id"),
    name: fieldFromFormData(form, "name"),
    userLimit: fieldFromFormData(form, "userLimit"),
    roomLimit: fieldFromFormData(form, "roomLimit"),
    monthlyPriceKzt: fieldFromFormData(form, "monthlyPriceKzt"),
    // checkbox: присутствует только если отмечен.
    isActive: form.get("isActive") ?? undefined,
  };
}
