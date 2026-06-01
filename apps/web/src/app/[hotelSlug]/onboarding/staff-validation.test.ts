import { describe, expect, it } from "vitest";

import {
  STAFF_INVITE_MAX,
  fieldErrorsFromZod,
  localizeStaffInviteError,
  staffInviteSchema,
} from "./staff-validation";

/**
 * Тесты валидации шага STAFF_USERS (task 9.6, Req 18.13).
 */

describe("staffInviteSchema (Req 18.13)", () => {
  it("принимает валидное приглашение", () => {
    const r = staffInviteSchema.safeParse({
      email: "user@example.kz",
      role: "RECEPTIONIST",
    });
    expect(r.success).toBe(true);
  });

  it("нормализует email (trim + lowercase)", () => {
    const r = staffInviteSchema.safeParse({
      email: "  User@Example.KZ ",
      role: "HOUSEKEEPER",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.email).toBe("user@example.kz");
    }
  });

  it("отклоняет невалидный email", () => {
    expect(
      staffInviteSchema.safeParse({ email: "nope", role: "RECEPTIONIST" })
        .success,
    ).toBe(false);
  });

  it("отклоняет email длиннее 254", () => {
    const longEmail = `${"a".repeat(250)}@x.kz`;
    expect(
      staffInviteSchema.safeParse({ email: longEmail, role: "RECEPTIONIST" })
        .success,
    ).toBe(false);
  });

  it("отклоняет роль вне RECEPTIONIST/HOUSEKEEPER", () => {
    expect(
      staffInviteSchema.safeParse({ email: "a@b.kz", role: "HOTEL_OWNER" })
        .success,
    ).toBe(false);
    expect(
      staffInviteSchema.safeParse({ email: "a@b.kz", role: "SUPER_ADMIN" })
        .success,
    ).toBe(false);
  });

  it("принимает обе допустимые роли", () => {
    for (const role of ["RECEPTIONIST", "HOUSEKEEPER"]) {
      expect(
        staffInviteSchema.safeParse({ email: "a@b.kz", role }).success,
      ).toBe(true);
    }
  });
});

describe("fieldErrorsFromZod", () => {
  it("маппит ошибки на поля", () => {
    const r = staffInviteSchema.safeParse({ email: "nope", role: "X" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errs = fieldErrorsFromZod(r.error);
      expect(errs.email).toBe("errors.onboarding.staff.emailInvalid");
      expect(errs.role).toBe("errors.onboarding.staff.roleInvalid");
    }
  });
});

describe("localizeStaffInviteError (Req 12.13)", () => {
  it("локализует лимит и падает на ru", () => {
    expect(
      localizeStaffInviteError("errors.onboarding.staff.limitReached", "en"),
    ).toContain(String(STAFF_INVITE_MAX));
    expect(
      localizeStaffInviteError(
        "errors.onboarding.staff.emailTaken",
        "fr" as never,
      ),
    ).toContain("приглашение");
  });
});
