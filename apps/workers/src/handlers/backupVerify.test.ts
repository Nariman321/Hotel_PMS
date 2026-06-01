/**
 * Тесты оркестрации `backup-verify` (task 14.4, Req 20.5, 20.7, 20.8).
 */

import { describe, expect, it, vi } from "vitest";

import {
  noopBackupVerifier,
  runBackupVerify,
  type BackupSnapshot,
  type BackupStore,
  type BackupVerifier,
  type VerifyOutcome,
} from "./backupVerify.js";

const SNAPSHOT: BackupSnapshot = {
  id: "snap-1",
  sha256: "ABCDEF",
  location: "s3://bucket/snap-1.dump",
};

function makeStore(snapshot: BackupSnapshot | null): {
  store: BackupStore;
  recorded: VerifyOutcome[];
} {
  const recorded: VerifyOutcome[] = [];
  const store: BackupStore = {
    async latestSnapshot() {
      return snapshot;
    },
    async recordResult(_id, outcome) {
      recorded.push(outcome);
    },
  };
  return { store, recorded };
}

describe("runBackupVerify", () => {
  it("skipped, когда нет снапшота", async () => {
    const { store, recorded } = makeStore(null);
    const { outcome } = await runBackupVerify(store, noopBackupVerifier);
    expect(outcome).toEqual({ kind: "skipped", reason: "no_snapshot" });
    expect(recorded).toHaveLength(0);
  });

  it("skipped, когда verifier не сконфигурирован", async () => {
    const { store, recorded } = makeStore(SNAPSHOT);
    const { outcome } = await runBackupVerify(store, noopBackupVerifier);
    expect(outcome).toEqual({
      kind: "skipped",
      reason: "verifier_not_configured",
    });
    expect(recorded).toHaveLength(0);
  });

  it("verified при совпадении SHA и успешном restore", async () => {
    const { store, recorded } = makeStore(SNAPSHOT);
    const verifier: BackupVerifier = {
      enabled: true,
      computeSha256: vi.fn(async () => "abcdef"), // case-insensitive
      testRestore: vi.fn(async () => true),
    };
    const { outcome } = await runBackupVerify(store, verifier);
    expect(outcome).toEqual({ kind: "verified" });
    expect(recorded).toEqual([{ kind: "verified" }]);
  });

  it("failed при несовпадении SHA (restore не вызывается)", async () => {
    const { store, recorded } = makeStore(SNAPSHOT);
    const testRestore = vi.fn(async () => true);
    const verifier: BackupVerifier = {
      enabled: true,
      computeSha256: async () => "deadbeef",
      testRestore,
    };
    const { outcome } = await runBackupVerify(store, verifier);
    expect(outcome).toEqual({ kind: "failed", reason: "sha256_mismatch" });
    expect(testRestore).not.toHaveBeenCalled();
    expect(recorded).toEqual([{ kind: "failed", reason: "sha256_mismatch" }]);
  });

  it("failed, когда restore не прошёл", async () => {
    const { store, recorded } = makeStore(SNAPSHOT);
    const verifier: BackupVerifier = {
      enabled: true,
      computeSha256: async () => "abcdef",
      testRestore: async () => false,
    };
    const { outcome } = await runBackupVerify(store, verifier);
    expect(outcome).toEqual({ kind: "failed", reason: "restore_failed" });
    expect(recorded).toEqual([{ kind: "failed", reason: "restore_failed" }]);
  });

  it("failed с сообщением исключения verifier", async () => {
    const { store, recorded } = makeStore(SNAPSHOT);
    const verifier: BackupVerifier = {
      enabled: true,
      computeSha256: async () => {
        throw new Error("network down");
      },
      testRestore: async () => true,
    };
    const { outcome } = await runBackupVerify(store, verifier);
    expect(outcome).toEqual({ kind: "failed", reason: "network down" });
    expect(recorded).toEqual([{ kind: "failed", reason: "network down" }]);
  });
});
