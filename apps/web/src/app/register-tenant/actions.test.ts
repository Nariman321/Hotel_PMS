/**
 * Hotel PMS — unit-тесты `mapP2002ToFieldErrors` (task 2.9).
 *
 * Маппер чисто-функциональный, не дёргает Prisma/БД, поэтому
 * тестируем его в plain Node-окружении. Покрываем оба unique-
 * индекса, по которым `prisma.$transaction` в `registerTenantAction`
 * может уронить запрос в гонке pre-check ↔ insert (Req 11.3
 * defense-in-depth, Req 1.6).
 *
 * Validates: Requirements 1.6, 11.3
 */

import { describe, expect, it } from "vitest";

import { Prisma } from "@hotel-pms/db";

import { mapP2002ToFieldErrors } from "./map-p2002";

/** Удобный конструктор `Prisma.PrismaClientKnownRequestError`. */
function makeKnownError(
  code: string,
  meta: Record<string, unknown>,
): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("simulated", {
    code,
    clientVersion: "test",
    meta,
  });
}

describe("mapP2002ToFieldErrors — unique violation taxonomy", () => {
  it("maps Tenant_slug_key (target=['slug']) to hotelSlug.slugTaken", () => {
    const err = makeKnownError("P2002", { target: ["slug"] });
    expect(mapP2002ToFieldErrors(err)).toEqual({
      hotelSlug: "errors.tenant.slugTaken",
    });
  });

  it("maps User_email_tenantId_key (target=['email','tenantId']) to ownerEmail.emailTaken", () => {
    const err = makeKnownError("P2002", { target: ["email", "tenantId"] });
    expect(mapP2002ToFieldErrors(err)).toEqual({
      ownerEmail: "errors.tenant.emailTaken",
    });
  });

  it("maps both targets when Prisma surfaces a multi-field violation", () => {
    // Теоретический случай: два индекса попали в один отчёт.
    // Маппер должен сложить ошибки на оба поля.
    const err = makeKnownError("P2002", {
      target: ["slug", "email", "tenantId"],
    });
    expect(mapP2002ToFieldErrors(err)).toEqual({
      hotelSlug: "errors.tenant.slugTaken",
      ownerEmail: "errors.tenant.emailTaken",
    });
  });

  it("normalizes a string `target` (driver variation) into the slug case", () => {
    // Некоторые сборки Prisma возвращают `target` строкой, а не массивом —
    // маппер обязан выдержать оба формата.
    const err = makeKnownError("P2002", { target: "slug" });
    expect(mapP2002ToFieldErrors(err)).toEqual({
      hotelSlug: "errors.tenant.slugTaken",
    });
  });

  it("returns an empty object for an unrelated unique index", () => {
    // На случай, если в будущем добавится unique-индекс на колонку,
    // которая не относится к slug/email — UI должен отрисовать
    // общий `errors.tenant.unknown`, а не маппить наугад.
    const err = makeKnownError("P2002", {
      target: ["someOtherUniqueColumn"],
    });
    expect(mapP2002ToFieldErrors(err)).toEqual({});
  });

  it("returns an empty object when meta.target is missing", () => {
    const err = makeKnownError("P2002", {});
    expect(mapP2002ToFieldErrors(err)).toEqual({});
  });

  it("returns an empty object for non-P2002 known errors", () => {
    // P2003 — foreign key violation: маппинга на поля формы у нас нет,
    // потому такие ошибки попадают в общий form-level handler.
    const err = makeKnownError("P2003", { field_name: "tenantId" });
    expect(mapP2002ToFieldErrors(err)).toEqual({});
  });
});
