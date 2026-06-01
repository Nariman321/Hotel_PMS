/**
 * Hotel PMS — unit-тесты ядра RBAC (task 2.6).
 *
 * Тестируем чистую логику авторизации из `./rbac` без подъёма Next.js,
 * NextAuth и Prisma — модуль импортирует только типы, поэтому исполняется
 * в обычном Node-окружении. Server-only обвязка `require-role.ts`
 * (`auth()` + `resolveTenant()`) покрывается интеграционным harness в
 * фазе 18; здесь сосредоточены сценарии решений RBAC из task 2.6:
 * роль разрешена / запрещена, cross-tenant запрет, поведение SUPER_ADMIN.
 *
 * Validates: Requirements 2.4, 2.5, 2.6, 2.7, 2.8, 2.11, 1.4
 */

import { describe, expect, it } from "vitest";

import {
  authorize,
  assertRoleAllowed,
  assertSameTenant,
  isRoleAllowed,
  isAccessDeniedError,
  localizeAccessError,
  CrossTenantError,
  ForbiddenError,
  UnauthenticatedError,
  FALLBACK_LOCALE,
  type AuthSubject,
  type Role,
} from "@/lib/rbac";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

const ALL_ROLES: readonly Role[] = [
  "SUPER_ADMIN",
  "HOTEL_OWNER",
  "RECEPTIONIST",
  "HOUSEKEEPER",
];

function subject(role: Role, tenantId: string | null): AuthSubject {
  return { role, tenantId };
}

describe("isRoleAllowed", () => {
  it("returns true when the role is in the allowed set", () => {
    expect(isRoleAllowed("RECEPTIONIST", ["RECEPTIONIST", "HOTEL_OWNER"])).toBe(
      true,
    );
  });

  it("returns false when the role is not in the allowed set", () => {
    expect(isRoleAllowed("HOUSEKEEPER", ["RECEPTIONIST", "HOTEL_OWNER"])).toBe(
      false,
    );
  });

  it("returns false for an empty allowed set (Req 2.11)", () => {
    expect(isRoleAllowed("HOTEL_OWNER", [])).toBe(false);
  });
});

describe("assertRoleAllowed", () => {
  it("passes for an allowed role", () => {
    expect(() =>
      assertRoleAllowed(subject("HOTEL_OWNER", TENANT_A), ["HOTEL_OWNER"]),
    ).not.toThrow();
  });

  it("throws ForbiddenError for a disallowed role (Req 2.11)", () => {
    expect(() =>
      assertRoleAllowed(subject("HOUSEKEEPER", TENANT_A), ["HOTEL_OWNER"]),
    ).toThrow(ForbiddenError);
  });

  it("HOUSEKEEPER cannot reach reservation/folio actions (Req 2.8)", () => {
    // Типичный набор для операций с бронированиями/счётом.
    const reservationRoles: readonly Role[] = ["HOTEL_OWNER", "RECEPTIONIST"];
    expect(() =>
      assertRoleAllowed(subject("HOUSEKEEPER", TENANT_A), reservationRoles),
    ).toThrow(ForbiddenError);
  });

  it("RECEPTIONIST cannot reach owner-only actions like reverse (Req 2.7)", () => {
    expect(() =>
      assertRoleAllowed(subject("RECEPTIONIST", TENANT_A), ["HOTEL_OWNER"]),
    ).toThrow(ForbiddenError);
  });

  it("carries the offending role in error params for audit", () => {
    try {
      assertRoleAllowed(subject("HOUSEKEEPER", TENANT_A), ["HOTEL_OWNER"]);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(ForbiddenError);
      expect((err as ForbiddenError).code).toBe("AUTHZ_DENIED");
      expect((err as ForbiddenError).httpStatus).toBe(403);
      expect((err as ForbiddenError).params).toEqual({ role: "HOUSEKEEPER" });
    }
  });
});

describe("assertSameTenant (cross-tenant access, Req 1.4 / 2.6)", () => {
  it("passes when a tenant-bound user acts on their own tenant", () => {
    expect(() =>
      assertSameTenant(subject("HOTEL_OWNER", TENANT_A), TENANT_A),
    ).not.toThrow();
  });

  it("throws CrossTenantError when acting on another tenant", () => {
    expect(() =>
      assertSameTenant(subject("HOTEL_OWNER", TENANT_A), TENANT_B),
    ).toThrow(CrossTenantError);
  });

  it("rejects every tenant-bound role on a foreign tenant", () => {
    for (const role of [
      "HOTEL_OWNER",
      "RECEPTIONIST",
      "HOUSEKEEPER",
    ] as const) {
      expect(() => assertSameTenant(subject(role, TENANT_A), TENANT_B)).toThrow(
        CrossTenantError,
      );
    }
  });

  it("rejects a tenant-bound role whose tenantId is null", () => {
    expect(() =>
      assertSameTenant(subject("RECEPTIONIST", null), TENANT_A),
    ).toThrow(CrossTenantError);
  });

  it("SUPER_ADMIN bypasses the cross-tenant check entirely (Req 2.5)", () => {
    expect(() =>
      assertSameTenant(subject("SUPER_ADMIN", null), TENANT_A),
    ).not.toThrow();
    expect(() =>
      assertSameTenant(subject("SUPER_ADMIN", null), TENANT_B),
    ).not.toThrow();
  });

  it("records both tenant ids in error params for audit", () => {
    try {
      assertSameTenant(subject("HOTEL_OWNER", TENANT_A), TENANT_B);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CrossTenantError);
      expect((err as CrossTenantError).code).toBe("CROSS_TENANT_DENIED");
      expect((err as CrossTenantError).params).toEqual({
        subjectTenantId: TENANT_A,
        resourceTenantId: TENANT_B,
      });
    }
  });
});

describe("authorize (combined gate)", () => {
  it("throws UnauthenticatedError when there is no subject (Req 2.9)", () => {
    expect(() => authorize(null, { allowedRoles: ALL_ROLES })).toThrow(
      UnauthenticatedError,
    );
    expect(() => authorize(undefined, { allowedRoles: ALL_ROLES })).toThrow(
      UnauthenticatedError,
    );
  });

  it("returns the subject when role is allowed and tenant matches", () => {
    const result = authorize(subject("RECEPTIONIST", TENANT_A), {
      allowedRoles: ["RECEPTIONIST", "HOTEL_OWNER"],
      tenantId: TENANT_A,
    });
    expect(result).toEqual({ role: "RECEPTIONIST", tenantId: TENANT_A });
  });

  it("denies role before tenant: ForbiddenError when role not allowed", () => {
    expect(() =>
      authorize(subject("HOUSEKEEPER", TENANT_A), {
        allowedRoles: ["HOTEL_OWNER"],
        tenantId: TENANT_A,
      }),
    ).toThrow(ForbiddenError);
  });

  it("denies cross-tenant even when the role is allowed (Req 1.4)", () => {
    expect(() =>
      authorize(subject("HOTEL_OWNER", TENANT_A), {
        allowedRoles: ["HOTEL_OWNER"],
        tenantId: TENANT_B,
      }),
    ).toThrow(CrossTenantError);
  });

  it("skips the tenant check when no tenantId is provided", () => {
    const result = authorize(subject("HOTEL_OWNER", TENANT_A), {
      allowedRoles: ["HOTEL_OWNER"],
    });
    expect(result.tenantId).toBe(TENANT_A);
  });

  it("treats null tenantId option as 'no tenant check'", () => {
    // SUPER_ADMIN global action: tenantId option null → role-only gate.
    const result = authorize(subject("SUPER_ADMIN", null), {
      allowedRoles: ["SUPER_ADMIN"],
      tenantId: null,
    });
    expect(result.role).toBe("SUPER_ADMIN");
  });

  it("SUPER_ADMIN passes a tenant-scoped action across tenants (Req 2.5)", () => {
    const result = authorize(subject("SUPER_ADMIN", null), {
      allowedRoles: ["SUPER_ADMIN", "HOTEL_OWNER"],
      tenantId: TENANT_B,
    });
    expect(result.role).toBe("SUPER_ADMIN");
  });

  it("SUPER_ADMIN still denied when its role is not in the allowed set", () => {
    // SUPER_ADMIN не имеет доступа к данным конкретного тенанта, если
    // Server Action не перечисляет его роль (Req 2.6 — owner-only поток).
    expect(() =>
      authorize(subject("SUPER_ADMIN", null), {
        allowedRoles: ["HOTEL_OWNER"],
        tenantId: TENANT_A,
      }),
    ).toThrow(ForbiddenError);
  });
});

describe("localization (Req 12.13 fallback to ru)", () => {
  it("localizes forbidden error in all supported locales", () => {
    const err = new ForbiddenError();
    expect(localizeAccessError(err, "ru")).toBe(
      "Недостаточно прав для выполнения операции.",
    );
    expect(localizeAccessError(err, "kk")).toContain("құқығыңыз");
    expect(localizeAccessError(err, "en")).toBe(
      "You do not have permission to perform this action.",
    );
  });

  it("localizes cross-tenant error", () => {
    const err = new CrossTenantError();
    expect(localizeAccessError(err, "en")).toBe(
      "Access to another hotel's data is denied.",
    );
  });

  it("defaults to ru when locale is omitted", () => {
    const err = new UnauthenticatedError();
    expect(localizeAccessError(err)).toBe(
      localizeAccessError(err, FALLBACK_LOCALE),
    );
    expect(localizeAccessError(err, FALLBACK_LOCALE)).toBe(
      "Необходимо войти в систему.",
    );
  });

  it(".localize() instance method mirrors localizeAccessError", () => {
    const err = new ForbiddenError();
    expect(err.localize("kk")).toBe(localizeAccessError(err, "kk"));
  });
});

describe("ActionError serialization", () => {
  it("forbidden serializes with code, key and params", () => {
    const err = new ForbiddenError({ role: "HOUSEKEEPER" });
    expect(err.toActionError()).toEqual({
      code: "AUTHZ_DENIED",
      messageKey: "errors.access.forbidden",
      params: { role: "HOUSEKEEPER" },
    });
  });

  it("unauthenticated serializes without params", () => {
    const err = new UnauthenticatedError();
    expect(err.toActionError()).toEqual({
      code: "UNAUTHENTICATED",
      messageKey: "errors.access.unauthenticated",
    });
  });
});

describe("isAccessDeniedError type guard", () => {
  it("recognizes our access errors", () => {
    expect(isAccessDeniedError(new ForbiddenError())).toBe(true);
    expect(isAccessDeniedError(new CrossTenantError())).toBe(true);
    expect(isAccessDeniedError(new UnauthenticatedError())).toBe(true);
  });

  it("rejects unrelated errors and values", () => {
    expect(isAccessDeniedError(new Error("boom"))).toBe(false);
    expect(isAccessDeniedError("nope")).toBe(false);
    expect(isAccessDeniedError(null)).toBe(false);
  });
});
