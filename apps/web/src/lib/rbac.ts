/**
 * Hotel PMS — ядро RBAC и cross-tenant авторизации (task 2.6).
 *
 * Этот модуль НАМЕРЕННО не имеет runtime-зависимостей: он импортирует
 * только типы (`import type`), которые стираются при компиляции. Благодаря
 * этому чистая логика авторизации (роль разрешена / запрещена,
 * принадлежность тенанту) тестируется в обычном Node-окружении без
 * подъёма Next.js, NextAuth и Prisma. Server-side обвязка с `auth()` и
 * `resolveTenant()` живёт отдельно в `./require-role` (`"server-only"`).
 *
 * Покрываемые требования:
 *   - Req 2.4   — ровно одна роль из {SUPER_ADMIN, HOTEL_OWNER,
 *                 RECEPTIONIST, HOUSEKEEPER} у каждого пользователя.
 *   - Req 2.5   — SUPER_ADMIN работает поверх всех тенантов (cross-tenant
 *                 проверка его не ограничивает).
 *   - Req 2.6   — HOTEL_OWNER имеет полный доступ ТОЛЬКО к своему тенанту.
 *   - Req 2.7/2.8 — RECEPTIONIST / HOUSEKEEPER ограничены своим тенантом
 *                 и своим набором функций (набор функций задаётся
 *                 списком `allowedRoles` на каждом конкретном Server Action).
 *   - Req 2.11  — обращение к функции, не разрешённой ролью, отклоняется
 *                 без изменения состояния (мы бросаем `ForbiddenError`
 *                 ДО любого Prisma-запроса).
 *   - Req 1.4   — обращение к ресурсу чужого тенанта отклоняется
 *                 (`CrossTenantError`).
 *
 * Локализация (design.md «Error Handling»). Каждая ошибка несёт
 * стабильный `messageKey` (next-intl-совместимый ключ) + `code` для
 * аудита (`AUTHZ_DENIED`). Так как next-intl подключается отдельной
 * задачей 12.8, здесь же держим резервную таблицу сообщений ru/kk/en с
 * fallback на ru (Req 12.13), чтобы access-denied ошибка была реально
 * локализуемой уже сейчас. UI после 12.8 будет рендерить через
 * `t(error.messageKey)`, а до тех пор — через `localizeAccessError`.
 */

import type { Role } from "@hotel-pms/db";

// Реэкспорт доменного типа Role, чтобы потребители RBAC импортировали
// его из одной точки (`@/lib/rbac`) вместе с ошибками и гейтами.
export type { Role } from "@hotel-pms/db";

/** Поддерживаемые языки интерфейса (Req 12.1). Fallback — `ru` (Req 12.13). */
export type SupportedLocale = "ru" | "kk" | "en";

/** Язык по умолчанию для резерва локализованных сообщений (Req 12.13). */
export const FALLBACK_LOCALE: SupportedLocale = "ru";

/**
 * Сериализуемая форма ошибки для ответа Server Action
 * (design.md «Локализация ошибок»). Клиент рендерит сообщение через
 * `t(messageKey, params)`.
 */
export interface ActionError {
  readonly code: string;
  readonly messageKey: string;
  readonly params?: Record<string, unknown>;
}

/**
 * Код результата авторизации для аудита (`AuditLog.outcome` + `eventType`).
 * Все три трактуются клиентом как «нет доступа» с HTTP 401/403.
 */
export type AccessDeniedCode =
  | "UNAUTHENTICATED"
  | "AUTHZ_DENIED"
  | "CROSS_TENANT_DENIED";

/**
 * Резервные локализованные сообщения для access-denied ошибок.
 * Источник правды до подключения next-intl (task 12.8). Ключи совпадают
 * с теми, что попадут в `messages/{ru,kk,en}.json`.
 */
const ACCESS_DENIED_MESSAGES: Readonly<
  Record<string, Readonly<Record<SupportedLocale, string>>>
> = {
  "errors.access.unauthenticated": {
    ru: "Необходимо войти в систему.",
    kk: "Жүйеге кіру қажет.",
    en: "Authentication is required.",
  },
  "errors.access.forbidden": {
    ru: "Недостаточно прав для выполнения операции.",
    kk: "Бұл әрекетті орындауға құқығыңыз жеткіліксіз.",
    en: "You do not have permission to perform this action.",
  },
  "errors.access.crossTenant": {
    ru: "Доступ к данным другого отеля запрещён.",
    kk: "Басқа қонақүйдің деректеріне қол жеткізуге тыйым салынған.",
    en: "Access to another hotel's data is denied.",
  },
};

/**
 * Базовый класс ошибок авторизации. Несёт `code` (для аудита),
 * `messageKey` (для i18n) и `httpStatus`. `Error.message` заполняется
 * русским резервом, чтобы даже не пойманная ошибка была читаемой в логе.
 */
export abstract class AccessDeniedError extends Error {
  abstract readonly code: AccessDeniedCode;
  abstract readonly messageKey: string;
  abstract readonly httpStatus: 401 | 403;
  readonly params?: Record<string, unknown>;

  protected constructor(messageKey: string, params?: Record<string, unknown>) {
    // Резерв ru для Error.message; полноценная локализация — через messageKey.
    super(ACCESS_DENIED_MESSAGES[messageKey]?.[FALLBACK_LOCALE] ?? messageKey);
    this.name = new.target.name;
    this.params = params;
  }

  /** Преобразовать в сериализуемый `ActionError` для ответа Server Action. */
  toActionError(): ActionError {
    return this.params !== undefined
      ? { code: this.code, messageKey: this.messageKey, params: this.params }
      : { code: this.code, messageKey: this.messageKey };
  }

  /** Локализованный текст ошибки на указанном языке с резервом на ru. */
  localize(locale: SupportedLocale = FALLBACK_LOCALE): string {
    return localizeAccessError(this, locale);
  }
}

/** Пользователь не аутентифицирован (Req 2.9). HTTP 401. */
export class UnauthenticatedError extends AccessDeniedError {
  readonly code = "UNAUTHENTICATED" as const;
  readonly messageKey = "errors.access.unauthenticated";
  readonly httpStatus = 401 as const;

  constructor() {
    super("errors.access.unauthenticated");
  }
}

/** Роль пользователя не входит в список разрешённых (Req 2.11). HTTP 403. */
export class ForbiddenError extends AccessDeniedError {
  readonly code = "AUTHZ_DENIED" as const;
  readonly messageKey = "errors.access.forbidden";
  readonly httpStatus = 403 as const;

  constructor(params?: Record<string, unknown>) {
    super("errors.access.forbidden", params);
  }
}

/** Пользователь обращается к ресурсу чужого тенанта (Req 1.4, 2.6). HTTP 403. */
export class CrossTenantError extends AccessDeniedError {
  readonly code = "CROSS_TENANT_DENIED" as const;
  readonly messageKey = "errors.access.crossTenant";
  readonly httpStatus = 403 as const;

  constructor(params?: Record<string, unknown>) {
    super("errors.access.crossTenant", params);
  }
}

/**
 * Субъект авторизации — минимальный срез сессии, нужный для решений RBAC.
 * Собирается из `session.user` (role + tenantId). `tenantId === null`
 * только у SUPER_ADMIN (см. schema.prisma и design.md §4.4).
 */
export interface AuthSubject {
  readonly role: Role;
  readonly tenantId: string | null;
}

/** Параметры комбинированной проверки `authorize`. */
export interface AuthorizeOptions {
  /** Роли, которым разрешена операция. Пустой список запрещает всем. */
  readonly allowedRoles: readonly Role[];
  /**
   * Тенант, над которым выполняется операция. Если задан — выполняется
   * cross-tenant проверка (SUPER_ADMIN от неё освобождён). Если не задан
   * (`undefined`/`null`) — проверяется только роль.
   */
  readonly tenantId?: string | null;
}

/** Возвращает `true`, если роль входит в список разрешённых. */
export function isRoleAllowed(
  role: Role,
  allowedRoles: readonly Role[],
): boolean {
  return allowedRoles.includes(role);
}

/**
 * Бросает `ForbiddenError`, если роль субъекта не входит в `allowedRoles`
 * (Req 2.11). Чистая функция — не трогает БД и сессию.
 */
export function assertRoleAllowed(
  subject: AuthSubject,
  allowedRoles: readonly Role[],
): void {
  if (!isRoleAllowed(subject.role, allowedRoles)) {
    throw new ForbiddenError({ role: subject.role });
  }
}

/**
 * Бросает `CrossTenantError`, если субъект пытается действовать в чужом
 * тенанте (Req 1.4, 2.6).
 *
 * Правило cross-tenant:
 *   - SUPER_ADMIN (`tenantId === null`) — освобождён: по Req 2.5 он
 *     управляет всеми тенантами. Список `allowedRoles` конкретного
 *     Server Action отдельно решает, пускать ли SUPER_ADMIN в эту
 *     операцию вообще.
 *   - Любая tenant-bound роль (HOTEL_OWNER / RECEPTIONIST / HOUSEKEEPER)
 *     SHALL иметь `subject.tenantId`, строго равный `tenantId` ресурса.
 *     Несовпадение или `null` у tenant-bound роли → отказ.
 *
 * Это application-уровень defense-in-depth поверх PostgreSQL RLS:
 * `withTenant()` всё равно физически отрежет чужие строки на уровне БД,
 * но `assertSameTenant` даёт ранний локализованный отказ без обращения
 * к Prisma и без изменения состояния (Req 1.4).
 */
export function assertSameTenant(subject: AuthSubject, tenantId: string): void {
  if (subject.role === "SUPER_ADMIN") {
    return;
  }
  if (subject.tenantId === null || subject.tenantId !== tenantId) {
    throw new CrossTenantError({
      subjectTenantId: subject.tenantId,
      resourceTenantId: tenantId,
    });
  }
}

/**
 * Комбинированная авторизация Server Action: аутентификация → роль →
 * (опционально) принадлежность тенанту. Возвращает субъект при успехе,
 * иначе бросает соответствующую `AccessDeniedError`.
 *
 *   - `subject == null`            → `UnauthenticatedError` (Req 2.9).
 *   - роль не в `allowedRoles`     → `ForbiddenError` (Req 2.11).
 *   - `tenantId` задан и чужой     → `CrossTenantError` (Req 1.4, 2.6).
 *
 * Порядок важен: сперва аутентификация, затем роль, затем тенант —
 * чтобы не раскрывать существование ресурса до проверки прав.
 */
export function authorize(
  subject: AuthSubject | null | undefined,
  options: AuthorizeOptions,
): AuthSubject {
  if (!subject) {
    throw new UnauthenticatedError();
  }

  assertRoleAllowed(subject, options.allowedRoles);

  if (options.tenantId !== undefined && options.tenantId !== null) {
    assertSameTenant(subject, options.tenantId);
  }

  return subject;
}

/**
 * Локализует access-denied ошибку. Неизвестный ключ или язык падает в
 * резерв на ru (Req 12.13). Используется UI до подключения next-intl.
 */
export function localizeAccessError(
  error: AccessDeniedError,
  locale: SupportedLocale = FALLBACK_LOCALE,
): string {
  const entry = ACCESS_DENIED_MESSAGES[error.messageKey];
  if (!entry) {
    return error.message;
  }
  return entry[locale] ?? entry[FALLBACK_LOCALE];
}

/** Type guard: является ли значение нашей access-denied ошибкой. */
export function isAccessDeniedError(
  value: unknown,
): value is AccessDeniedError {
  return value instanceof AccessDeniedError;
}
