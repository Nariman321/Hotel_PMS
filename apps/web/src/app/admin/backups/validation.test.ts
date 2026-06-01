/**
 * Hotel PMS — unit-тесты фильтра журнала бэкапов `/admin/backups`
 * (task 16.6, Req 20.11).
 *
 * Покрываем: валидность ISO-дат, диапазон ≤365 дней (включительно),
 * начало ≤ конец, дефолтный диапазон, маппинг результата на статусы,
 * локализацию ошибок/подписей (fallback ru), форматирование размера.
 *
 * Validates: Requirements 20.11, 12.13
 */

import { describe, expect, it } from "vitest";

import {
  BACKUP_RANGE_MAX_DAYS,
  backupStatusLabel,
  daysBetweenIso,
  defaultRange,
  formatBytes,
  isValidIsoDate,
  localizeBackupError,
  parseResult,
  statusesForResult,
  validateBackupFilter,
} from "./validation";

const TODAY = "2026-05-30";

describe("isValidIsoDate", () => {
  it.each(["2026-05-30", "2024-02-29", "2026-01-01", "2026-12-31"])(
    "accepts %s",
    (d) => {
      expect(isValidIsoDate(d)).toBe(true);
    },
  );

  it.each([
    "2026-13-01",
    "2026-00-10",
    "2026-02-30",
    "2025-02-29",
    "2026-5-3",
    "abc",
    "",
  ])("rejects %s", (d) => {
    expect(isValidIsoDate(d)).toBe(false);
  });
});

describe("daysBetweenIso", () => {
  it("counts calendar days", () => {
    expect(daysBetweenIso("2026-05-01", "2026-05-30")).toBe(29);
    expect(daysBetweenIso("2026-05-30", "2026-05-30")).toBe(0);
    expect(daysBetweenIso("2026-05-30", "2026-05-01")).toBe(-29);
  });
});

describe("parseResult / statusesForResult", () => {
  it("parses known results, defaults to ALL", () => {
    expect(parseResult("SUCCESS")).toBe("SUCCESS");
    expect(parseResult("FAILURE")).toBe("FAILURE");
    expect(parseResult("ALL")).toBe("ALL");
    expect(parseResult("garbage")).toBe("ALL");
    expect(parseResult(null)).toBe("ALL");
    expect(parseResult(undefined)).toBe("ALL");
  });

  it("maps result to BackupSnapshot statuses", () => {
    expect(statusesForResult("SUCCESS")).toEqual(["CREATED", "VERIFIED"]);
    expect(statusesForResult("FAILURE")).toEqual(["FAILED"]);
    expect(statusesForResult("ALL")).toEqual([]);
  });
});

describe("defaultRange", () => {
  it("returns last 30 days ending today", () => {
    expect(defaultRange(TODAY)).toEqual({
      fromIso: "2026-04-30",
      toIso: "2026-05-30",
    });
  });
});

describe("validateBackupFilter (Req 20.11)", () => {
  it("uses default range when both dates are empty", () => {
    const r = validateBackupFilter({ todayIso: TODAY });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.filter.fromIso).toBe("2026-04-30");
      expect(r.filter.toIso).toBe("2026-05-30");
      expect(r.filter.result).toBe("ALL");
      expect(r.filter.statuses).toEqual([]);
    }
  });

  it("accepts a valid explicit range and result", () => {
    const r = validateBackupFilter({
      fromIso: "2026-01-01",
      toIso: "2026-05-30",
      result: "FAILURE",
      todayIso: TODAY,
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.filter.statuses).toEqual(["FAILED"]);
    }
  });

  it("accepts exactly 365 days (inclusive)", () => {
    // delta + 1 = 365 → delta = 364.
    const r = validateBackupFilter({
      fromIso: "2025-06-01",
      toIso: "2026-05-31",
      todayIso: TODAY,
    });
    expect(daysBetweenIso("2025-06-01", "2026-05-31")).toBe(364);
    expect(r.ok).toBe(true);
  });

  it("rejects a range longer than 365 days", () => {
    const r = validateBackupFilter({
      fromIso: "2025-01-01",
      toIso: "2026-05-30",
      todayIso: TODAY,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("errors.backups.rangeTooLong");
    }
  });

  it("rejects start after end", () => {
    const r = validateBackupFilter({
      fromIso: "2026-05-30",
      toIso: "2026-05-01",
      todayIso: TODAY,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("errors.backups.rangeInvalid");
    }
  });

  it("rejects invalid dates", () => {
    const r = validateBackupFilter({
      fromIso: "2026-13-40",
      toIso: "2026-05-30",
      todayIso: TODAY,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("errors.backups.dateInvalid");
    }
  });

  it("falls back to today when only one bound is given", () => {
    const r = validateBackupFilter({ fromIso: "2026-05-01", todayIso: TODAY });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.filter.fromIso).toBe("2026-05-01");
      expect(r.filter.toIso).toBe(TODAY);
    }
  });

  it("respects BACKUP_RANGE_MAX_DAYS constant", () => {
    expect(BACKUP_RANGE_MAX_DAYS).toBe(365);
  });
});

describe("localizeBackupError (Req 12.13)", () => {
  it("localizes per locale", () => {
    expect(localizeBackupError("errors.backups.rangeTooLong", "ru")).toContain(
      "365",
    );
    expect(localizeBackupError("errors.backups.dateInvalid", "en")).toMatch(
      /valid dates/i,
    );
    expect(localizeBackupError("errors.backups.rangeInvalid", "kk")).toMatch(
      /күн/i,
    );
  });

  it("falls back to ru for an unknown locale", () => {
    // @ts-expect-error — намеренно неверная локаль.
    expect(localizeBackupError("errors.backups.dateInvalid", "fr")).toBe(
      localizeBackupError("errors.backups.dateInvalid", "ru"),
    );
  });
});

describe("backupStatusLabel (Req 12.13)", () => {
  it("localizes statuses", () => {
    expect(backupStatusLabel("VERIFIED", "ru")).toBe("Проверен");
    expect(backupStatusLabel("FAILED", "en")).toBe("Failed");
    expect(backupStatusLabel("CREATED", "kk")).toBe("Жасалды");
  });

  it("falls back to ru", () => {
    // @ts-expect-error — намеренно неверная локаль.
    expect(backupStatusLabel("VERIFIED", "fr")).toBe("Проверен");
  });
});

describe("formatBytes", () => {
  it.each<[number, string]>([
    [0, "0 Б"],
    [512, "512 Б"],
    [1024, "1.0 КБ"],
    [1536, "1.5 КБ"],
    [1048576, "1.0 МБ"],
    [1073741824, "1.0 ГБ"],
  ])("formats %d → %s", (input, expected) => {
    expect(formatBytes(input)).toBe(expected);
  });

  it("returns dash for invalid input", () => {
    expect(formatBytes(-1)).toBe("—");
    expect(formatBytes(NaN)).toBe("—");
  });
});
