/**
 * Тесты оркестрации `backup-alert` (task 16.5, Req 20.10).
 */

import { describe, expect, it, vi } from "vitest";

import {
  ALERT_MARKER,
  buildAlertMessage,
  isAlreadyAlerted,
  noopAlertNotifier,
  runBackupAlert,
  withAlertMarker,
  type AlertNotifier,
  type BackupAlertStore,
  type FailedBackup,
} from "./backupAlert.js";

function snap(id: string, notes: string | null = null): FailedBackup {
  return { id, createdAt: new Date("2026-05-30T10:00:00Z"), notes };
}

function makeStore(failures: FailedBackup[]): {
  store: BackupAlertStore;
  marked: string[];
  retried: string[];
} {
  const marked: string[] = [];
  const retried: string[] = [];
  const store: BackupAlertStore = {
    async listUnalertedFailures() {
      return failures;
    },
    async markAlerted(id) {
      marked.push(id);
    },
    async scheduleRetry(id) {
      retried.push(id);
    },
  };
  return { store, marked, retried };
}

describe("isAlreadyAlerted / withAlertMarker", () => {
  it("detects and appends marker idempotently", () => {
    expect(isAlreadyAlerted(null)).toBe(false);
    expect(isAlreadyAlerted("sha256_mismatch")).toBe(false);
    expect(isAlreadyAlerted(`sha256_mismatch ${ALERT_MARKER}`)).toBe(true);

    expect(withAlertMarker(null)).toBe(ALERT_MARKER);
    expect(withAlertMarker("reason")).toBe(`reason ${ALERT_MARKER}`);
    // Не дублируем маркер.
    expect(withAlertMarker(`reason ${ALERT_MARKER}`)).toBe(
      `reason ${ALERT_MARKER}`,
    );
  });
});

describe("buildAlertMessage", () => {
  it("includes id, time and reason; strips marker", () => {
    const msg = buildAlertMessage(
      snap("snap-1", `restore_failed ${ALERT_MARKER}`),
    );
    expect(msg.subject).toContain("snap-1");
    expect(msg.text).toContain("snap-1");
    expect(msg.text).toContain("restore_failed");
    expect(msg.text).not.toContain(ALERT_MARKER);
  });
});

describe("runBackupAlert", () => {
  it("no failures → empty result", async () => {
    const { store } = makeStore([]);
    const r = await runBackupAlert(store, noopAlertNotifier);
    expect(r.scanned).toBe(0);
    expect(r.alerted).toEqual([]);
    expect(r.retried).toEqual([]);
  });

  it("notifies + marks + retries when recipient configured", async () => {
    const { store, marked, retried } = makeStore([snap("a"), snap("b")]);
    const notify = vi.fn(async () => {});
    const notifier: AlertNotifier = { enabled: true, notify };

    const r = await runBackupAlert(store, notifier);

    expect(notify).toHaveBeenCalledTimes(2);
    expect(marked).toEqual(["a", "b"]);
    expect(retried).toEqual(["a", "b"]);
    expect(r.alerted).toEqual(["a", "b"]);
    expect(r.skippedNoRecipient).toBe(false);
  });

  it("retries but does NOT mark when no recipient (defer alert)", async () => {
    const { store, marked, retried } = makeStore([snap("a")]);

    const r = await runBackupAlert(store, noopAlertNotifier);

    expect(retried).toEqual(["a"]); // повтор всё равно ставится
    expect(marked).toEqual([]); // маркер не ставим — уведомим позже
    expect(r.alerted).toEqual([]);
    expect(r.skippedNoRecipient).toBe(true);
  });

  it("does not mark when delivery throws (retried on next tick)", async () => {
    const { store, marked } = makeStore([snap("a")]);
    const notifier: AlertNotifier = {
      enabled: true,
      notify: vi.fn(async () => {
        throw new Error("smtp down");
      }),
    };

    const r = await runBackupAlert(store, notifier);

    expect(marked).toEqual([]);
    expect(r.alerted).toEqual([]);
  });

  it("a failing scheduleRetry does not abort the rest", async () => {
    const marked: string[] = [];
    const store: BackupAlertStore = {
      async listUnalertedFailures() {
        return [snap("a"), snap("b")];
      },
      async markAlerted(id) {
        marked.push(id);
      },
      async scheduleRetry(id) {
        if (id === "a") {
          throw new Error("queue down");
        }
      },
    };
    const notifier: AlertNotifier = {
      enabled: true,
      notify: vi.fn(async () => {}),
    };

    const r = await runBackupAlert(store, notifier);

    // 'a' retry упал, но уведомление по обоим прошло.
    expect(r.retried).toEqual(["b"]);
    expect(marked).toEqual(["a", "b"]);
  });
});
