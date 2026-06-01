/**
 * Hotel PMS — unit-тесты детектора EXCLUDE-violation (task 4.2, Req 5.4,
 * 5.9).
 *
 * Проверяем `isReservationOverlapError` на различных формах, в которых
 * Prisma поднимает SQLSTATE 23P01 (meta.code, meta.constraint, текст
 * message), и на негативных случаях (другие ошибки → false).
 *
 * Validates: Requirements 5.4, 5.9
 */

import { describe, expect, it } from "vitest";

import { Prisma } from "@hotel-pms/db";

import {
  isReservationOverlapError,
  RESERVATION_OVERLAP_CONSTRAINT,
  SQLSTATE_EXCLUSION_VIOLATION,
} from "./overlap";

function knownError(
  message: string,
  code: string,
  meta?: Record<string, unknown>,
): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code,
    clientVersion: "test",
    meta,
  });
}

describe("isReservationOverlapError — positive (Req 5.4, 5.9)", () => {
  it("detects 23P01 in meta.code (P2010 raw query)", () => {
    const err = knownError("raw query failed", "P2010", {
      code: SQLSTATE_EXCLUSION_VIOLATION,
    });
    expect(isReservationOverlapError(err)).toBe(true);
  });

  it("detects constraint name in meta.constraint", () => {
    const err = knownError("constraint violated", "P2010", {
      constraint: RESERVATION_OVERLAP_CONSTRAINT,
    });
    expect(isReservationOverlapError(err)).toBe(true);
  });

  it("detects 23P01 in the message text", () => {
    const err = knownError(
      "ERROR: conflicting key value violates exclusion constraint (SQLSTATE 23P01)",
      "P2034",
    );
    expect(isReservationOverlapError(err)).toBe(true);
  });

  it("detects constraint name in the message text", () => {
    const err = knownError(
      `conflicting key value violates exclusion constraint "${RESERVATION_OVERLAP_CONSTRAINT}"`,
      "P2010",
    );
    expect(isReservationOverlapError(err)).toBe(true);
  });

  it("detects via PrismaClientUnknownRequestError message", () => {
    const err = new Prisma.PrismaClientUnknownRequestError(
      "db error: ERROR 23P01 exclusion_violation",
      { clientVersion: "test" },
    );
    expect(isReservationOverlapError(err)).toBe(true);
  });
});

describe("isReservationOverlapError — negative", () => {
  it("returns false for a unique-violation (P2002)", () => {
    const err = knownError("unique failed", "P2002", { target: ["key"] });
    expect(isReservationOverlapError(err)).toBe(false);
  });

  it("returns false for a plain Error", () => {
    expect(isReservationOverlapError(new Error("boom"))).toBe(false);
  });

  it("returns false for null/undefined/string", () => {
    expect(isReservationOverlapError(null)).toBe(false);
    expect(isReservationOverlapError(undefined)).toBe(false);
    expect(isReservationOverlapError("23P01")).toBe(false);
  });

  it("returns false for a known error without overlap markers", () => {
    const err = knownError("some other failure", "P2025", { cause: "x" });
    expect(isReservationOverlapError(err)).toBe(false);
  });

  it("exposes the SQLSTATE and constraint constants", () => {
    expect(SQLSTATE_EXCLUSION_VIOLATION).toBe("23P01");
    expect(RESERVATION_OVERLAP_CONSTRAINT).toBe("reservation_no_overlap");
  });
});
