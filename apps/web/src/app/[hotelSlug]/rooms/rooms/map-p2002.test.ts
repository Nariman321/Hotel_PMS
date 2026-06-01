/**
 * Hotel PMS — unit-тесты `mapP2002ToRoomFieldErrors` (task 3.2).
 *
 * Маппер чисто-функциональный, не дёргает Prisma/БД, поэтому тестируем
 * его в plain Node-окружении. Покрываем partial unique индекс
 * `Room_tenantId_number_active_key`, по которому транзакция в
 * `createRoomAction`/`updateRoomAction` может уронить запрос в гонке
 * pre-check ↔ insert (Req 3.7 defense-in-depth).
 *
 * Validates: Requirements 3.7, 3.9
 */

import { describe, expect, it } from "vitest";

import { Prisma } from "@hotel-pms/db";

import { mapP2002ToRoomFieldErrors } from "./map-p2002";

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

describe("mapP2002ToRoomFieldErrors — Room unique violation taxonomy", () => {
  it("maps Room_tenantId_number_active_key (target=['tenantId','number']) to number.numberTaken", () => {
    const err = makeKnownError("P2002", { target: ["tenantId", "number"] });
    expect(mapP2002ToRoomFieldErrors(err)).toEqual({
      number: "errors.room.numberTaken",
    });
  });

  it("normalizes a string `target` (driver variation) into the number case", () => {
    // Some Prisma driver versions surface `target` as a single string
    // instead of array — mapper must accept both.
    const err = makeKnownError("P2002", { target: "number" });
    expect(mapP2002ToRoomFieldErrors(err)).toEqual({
      number: "errors.room.numberTaken",
    });
  });

  it("returns an empty object for an unrelated unique index", () => {
    const err = makeKnownError("P2002", {
      target: ["someOtherUniqueColumn"],
    });
    expect(mapP2002ToRoomFieldErrors(err)).toEqual({});
  });

  it("returns an empty object when target lists only tenantId (no `number` column)", () => {
    // A multi-target without `number` must NOT produce a `numberTaken`
    // false positive. Prisma's `meta.target` is the full column set of
    // the violated index, so the absence of `number` means the conflict
    // is NOT on the room number index.
    const err = makeKnownError("P2002", { target: ["tenantId"] });
    expect(mapP2002ToRoomFieldErrors(err)).toEqual({});
  });

  it("returns an empty object when meta.target is missing", () => {
    const err = makeKnownError("P2002", {});
    expect(mapP2002ToRoomFieldErrors(err)).toEqual({});
  });

  it("returns an empty object for non-P2002 known errors", () => {
    // P2003 — foreign key violation: no field-level mapping.
    const err = makeKnownError("P2003", { field_name: "tenantId" });
    expect(mapP2002ToRoomFieldErrors(err)).toEqual({});
  });
});
