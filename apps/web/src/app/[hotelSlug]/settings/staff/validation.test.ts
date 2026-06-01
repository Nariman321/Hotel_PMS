import { describe, expect, it } from "vitest";

import {
  fieldErrorsFromZod,
  inviteStaffSchema,
  localizeInviteStaffError,
} from "./validation";

/**
 * Тесты валидации приглашения сотрудника (task 10.7, Req 19.12–19.14).
 */

describe("inviteStaffSchema", () => {
  it("принимает валидное приглашение", () => {
    expect(
      inviteStaffSchema.safeParse({ email: "a@b.kz", role: "RECEPTIONIST" })
        .success,
    ).toBe(true);
  });

  it("нормализует email", () => {
    const r = inviteStaffSchema.safeParse({
      email: "  User@B.KZ ",
      role: "HOUSEKEEPER",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.email).toBe("user@b.kz");
    }
  });

  it("отклоняет невалидный email и роль", () => {
    const r = inviteStaffSchema.safeParse({ email: "x", role: "HOTEL_OWNER" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const errs = fieldErrorsFromZod(r.error);
      expect(errs.email).toBe("errors.invite.emailInvalid");
      expect(errs.role).toBe("errors.invite.roleInvalid");
    }
  });
});

describe("localizeInviteStaffError", () => {
  it("локализует и падает на ru", () => {
    expect(
      localizeInviteStaffError("errors.invite.emailTaken", "en"),
    ).toContain("pending invitation");
    expect(
      localizeInviteStaffError("errors.invite.rateLimited", "fr" as never),
    ).toContain("лимит");
  });
});
