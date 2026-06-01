/**
 * Hotel PMS — unit-тесты `mapP2002ToRoomTypeFieldErrors` (task 3.1).
 *
 * Маппер чисто-функциональный, не дёргает Prisma/БД, поэтому тестируем
 * его в plain Node-окружении. Покрываем partial unique индекс
 * `RoomType_tenantId_code_active_key`, по которому транзакция в
 * `createRoomTypeAction`/`updateRoomTypeAction` может уронить запрос в
 * гонке pre-check ↔ insert (Req 3.3 defense-in-depth).
 *
 * Validates: Requirements 3.3, 3.9
 */

import { describe, expect, it } from "vitest";

import { Prisma } from "@hotel-pms/db";

import { mapP2002ToRoomTypeFieldErrors } from "./map-p2002";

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

describe("mapP2002ToRoomTypeFieldErrors — Room_Type unique violation taxonomy", () => {
  it("maps RoomType_tenantId_code_active_key (target=['tenantId','code']) to code.codeTaken", () => {
    const err = makeKnownError("P2002", { target: ["tenantId", "code"] });
    expect(mapP2002ToRoomTypeFieldErrors(err)).toEqual({
      code: "errors.roomType.codeTaken",
    });
  });

  it("normalizes a string `target` (driver variation) into the code case", () => {
    // Some Prisma driver versions surface `target` as a single string
    // instead of array — mapper must accept both.
    const err = makeKnownError("P2002", { target: "code" });
    expect(mapP2002ToRoomTypeFieldErrors(err)).toEqual({
      code: "errors.roomType.codeTaken",
    });
  });

  it("returns an empty object for an unrelated unique index", () => {
    const err = makeKnownError("P2002", {
      target: ["someOtherUniqueColumn"],
    });
    expect(mapP2002ToRoomTypeFieldErrors(err)).toEqual({});
  });

  it("returns an empty object when meta.target is missing", () => {
    const err = makeKnownError("P2002", {});
    expect(mapP2002ToRoomTypeFieldErrors(err)).toEqual({});
  });

  it("returns an empty object for non-P2002 known errors", () => {
    // P2003 — foreign key violation: no field-level mapping.
    const err = makeKnownError("P2003", { field_name: "tenantId" });
    expect(mapP2002ToRoomTypeFieldErrors(err)).toEqual({});
  });
});
