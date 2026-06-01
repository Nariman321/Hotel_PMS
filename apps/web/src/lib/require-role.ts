import "server-only";

/**
 * Hotel PMS — `requireRole` декоратор для Server Actions (task 2.6).
 *
 * Тонкая server-side обвязка над чистым ядром `./rbac`. Читает текущую
 * сессию через NextAuth `auth()` и текущий тенант через `resolveTenant()`,
 * после чего делегирует решение в `authorize(...)`. Сам по себе RLS уже
 * закрывает cross-tenant утечки на уровне БД (см. `withTenant`), а
 * `requireRole` даёт ранний локализованный отказ ДО любого Prisma-запроса
 * и без изменения состояния (Req 1.4, 2.11).
 *
 * Контракт совпадает с примером из design.md §11.2 / §15.3:
 *
 *   export async function reopenFolioAction(folioId: string, reason: string) {
 *     const session = await requireRole("HOTEL_OWNER")();
 *     // ...тут уже гарантированно нужная роль и свой тенант...
 *   }
 *
 * Варианты:
 *   - `requireRole("HOTEL_OWNER", "RECEPTIONIST")()`
 *       Проверяет роль И принадлежность тенанту (tenant резолвится из URL
 *       через `resolveTenant()`). Для tenant-scoped Server Actions это
 *       поведение по умолчанию — то, что нужно в 99% случаев.
 *
 *   - `requireRole("SUPER_ADMIN").global()`
 *       Проверяет только роль, БЕЗ резолва тенанта. Для `/admin/*`
 *       операций SUPER_ADMIN, которые не привязаны к конкретному отелю
 *       (Req 2.5). Не обращается к `resolveTenant()` — на admin-маршрутах
 *       заголовка `x-tenant-slug` нет.
 *
 *   - `requireRole(...).forTenant(tenantId)()`
 *       Проверяет роль и принадлежность ЯВНО переданному тенанту, без
 *       чтения заголовков. Полезно в фоновых сценариях/тестах и там, где
 *       tenantId уже известен.
 *
 * При запрете бросается `AccessDeniedError` (Unauthenticated / Forbidden /
 * CrossTenant). Вызывающий Server Action может поймать её и вернуть
 * `error.toActionError()` для локализованного рендера в UI, либо позволить
 * ей всплыть в `error.tsx` (design.md «Error Handling»: HTTP 401/403).
 */

import { auth } from "@/auth";
import { resolveTenant } from "@/lib/tenant";
import { authorize, type AuthSubject, type Role } from "@/lib/rbac";

/**
 * Преобразует сессию NextAuth в `AuthSubject` ядра RBAC.
 * `null`, если сессии нет (неаутентифицирован).
 */
async function currentSubject(): Promise<AuthSubject | null> {
  const session = await auth();
  if (!session?.user) {
    return null;
  }
  return { role: session.user.role, tenantId: session.user.tenantId };
}

/**
 * Результат успешной авторизации, передаваемый дальше в Server Action.
 * Расширяет `AuthSubject` стабильным `userId`, чтобы вызывающий код мог
 * писать `AuditLog.userId` без повторного `auth()`.
 */
export interface AuthorizedSession extends AuthSubject {
  readonly userId: string;
}

/**
 * Builder, который возвращает `requireRole(...)`. Вызов как функции
 * (`requireRole(...)()`) выполняет tenant-scoped проверку; методы
 * `.global()` и `.forTenant()` дают явные альтернативы.
 */
export interface RequireRoleGuard {
  /**
   * Tenant-scoped проверка (поведение по умолчанию): роль ∈ allowed И
   * пользователь принадлежит тенанту из URL (`resolveTenant()`).
   * SUPER_ADMIN проходит cross-tenant проверку всегда (Req 2.5).
   */
  (): Promise<AuthorizedSession>;
  /**
   * Проверка только роли, без резолва тенанта. Для SUPER_ADMIN-операций
   * на `/admin/*`, не привязанных к конкретному отелю (Req 2.5).
   */
  global(): Promise<AuthorizedSession>;
  /**
   * Tenant-scoped проверка против ЯВНО переданного `tenantId`
   * (без чтения заголовков запроса).
   */
  forTenant(tenantId: string): Promise<AuthorizedSession>;
}

async function buildAuthorized(
  allowedRoles: readonly Role[],
  tenantId: string | null,
): Promise<AuthorizedSession> {
  const subject = await currentSubject();
  authorize(subject, { allowedRoles, tenantId });

  // `authorize` уже бросил бы при `subject == null`; здесь он не null.
  const session = await auth();
  return {
    role: subject!.role,
    tenantId: subject!.tenantId,
    userId: session!.user.id,
  };
}

/**
 * Создаёт guard для перечисленных ролей. Хотя бы одна роль обязательна —
 * пустой список запретил бы операцию всем, что почти всегда ошибка; на
 * уровне типов требуем минимум один аргумент.
 */
export function requireRole(
  firstRole: Role,
  ...otherRoles: readonly Role[]
): RequireRoleGuard {
  const allowedRoles: readonly Role[] = [firstRole, ...otherRoles];

  const guard = (async (): Promise<AuthorizedSession> => {
    // Tenant-scoped по умолчанию: резолвим тенант из URL.
    const tenant = await resolveTenant();
    return buildAuthorized(allowedRoles, tenant.id);
  }) as RequireRoleGuard;

  guard.global = (): Promise<AuthorizedSession> =>
    buildAuthorized(allowedRoles, null);

  guard.forTenant = (tenantId: string): Promise<AuthorizedSession> =>
    buildAuthorized(allowedRoles, tenantId);

  return guard;
}

// Реэкспорт ошибок/типов ядра, чтобы Server Actions импортировали всё
// нужное из одной точки (`@/lib/require-role`).
export {
  AccessDeniedError,
  UnauthenticatedError,
  ForbiddenError,
  CrossTenantError,
  isAccessDeniedError,
  localizeAccessError,
  type ActionError,
  type AuthSubject,
} from "@/lib/rbac";
