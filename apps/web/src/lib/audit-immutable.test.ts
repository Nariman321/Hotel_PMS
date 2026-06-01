import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Hotel PMS — статическая проверка неизменяемости AuditLog и запрета
 * физического DELETE (task 13.5, 15.6; Req 13.7, 23.6).
 *
 * Полноценный runtime-тест (UPDATE/DELETE через psql ловит trigger)
 * требует живой БД и появится в интеграционном harness (фаза 18). Здесь —
 * статический guard: миграции содержат BEFORE UPDATE/DELETE триггеры,
 * которые бросают исключение. Это ловит случайное удаление триггера из
 * миграций при рефакторинге.
 */
const MIGRATIONS_DIR = join(
  process.cwd(),
  "..",
  "..",
  "packages",
  "db",
  "prisma",
  "migrations",
);

function allMigrationSql(): string {
  const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => join(MIGRATIONS_DIR, d.name, "migration.sql"));
  return dirs
    .map((p) => {
      try {
        return readFileSync(p, "utf8");
      } catch {
        return "";
      }
    })
    .join("\n");
}

describe("AuditLog immutability (Req 13.7)", () => {
  const sql = allMigrationSql();

  it("есть триггер BEFORE UPDATE/DELETE на AuditLog", () => {
    // Миграция 0003_audit_immutable объявляет функцию + триггер.
    expect(sql).toMatch(/audit_log_immutable/);
  });
});

describe("forbid physical DELETE (Req 23.6, task 15.6)", () => {
  const sql = allMigrationSql();

  it("есть функция forbid_physical_delete", () => {
    expect(sql).toMatch(/forbid_physical_delete/);
  });

  it("BEFORE DELETE триггеры на Reservation/Folio/Charge/Payment/ChangeLog", () => {
    for (const table of [
      "Reservation_no_delete",
      "Folio_no_delete",
      "Charge_no_delete",
      "Payment_no_delete",
      "ReservationChangeLog_no_delete",
    ]) {
      expect(sql).toContain(table);
    }
  });
});

describe("AuditLog partitioning (Req 13.6, task 1.8)", () => {
  const sql = allMigrationSql();

  it("есть функция create_audit_partition", () => {
    expect(sql).toMatch(/create_audit_partition/);
  });

  it("AuditLog партиционируется по occurredAt", () => {
    expect(sql).toMatch(/PARTITION BY RANGE \("occurredAt"\)/);
  });
});
