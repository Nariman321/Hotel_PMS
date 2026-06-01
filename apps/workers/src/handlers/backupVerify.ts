/**
 * Hotel PMS — worker `backup-verify` (task 14.4, Req 20.5, 20.7, 20.8).
 *
 * Раз в месяц берёт последний Backup_Snapshot, проверяет SHA-256
 * (Req 20.7), выполняет тестовый restore на эфемерный экземпляр
 * (Req 20.5, 20.8) и записывает результат в журнал (`BackupSnapshotMeta.
 * status` → VERIFIED | FAILED).
 *
 * Оркестрация отделена от Prisma и от реального S3/restore: `BackupStore`
 * читает/обновляет метаданные, `BackupVerifier` качает дамп, считает SHA
 * и делает restore. Реальный verifier подключается при сконфигурированном
 * S3 (env); без конфигурации — no-op verifier (`skipped`), чтобы dev/CI
 * не падали. Это делает воркер code-complete и активируемым ключами.
 */

export interface BackupSnapshot {
  readonly id: string;
  readonly sha256: string;
  readonly location: string;
}

export type VerifyOutcome =
  | { readonly kind: "verified" }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "skipped"; readonly reason: string };

export interface BackupStore {
  /** Последний снапшот со статусом CREATED (или null). */
  latestSnapshot(): Promise<BackupSnapshot | null>;
  /** Записать результат верификации в журнал (Req 20.8). */
  recordResult(id: string, outcome: VerifyOutcome): Promise<void>;
}

export interface BackupVerifier {
  /** Сконфигурирован ли реальный verifier (S3 + restore target). */
  readonly enabled: boolean;
  /** Скачать дамп и вернуть его фактический SHA-256 (Req 20.7). */
  computeSha256(location: string): Promise<string>;
  /** Тестовый restore на эфемерный инстанс (Req 20.5, 20.8). `true` = ок. */
  testRestore(location: string): Promise<boolean>;
}

export interface BackupVerifyResult {
  readonly outcome: VerifyOutcome;
}

/**
 * Один прогон верификации: берёт последний снапшот, сверяет SHA-256 и
 * делает тестовый restore. Если verifier не сконфигурирован — `skipped`.
 */
export async function runBackupVerify(
  store: BackupStore,
  verifier: BackupVerifier,
): Promise<BackupVerifyResult> {
  const snapshot = await store.latestSnapshot();
  if (!snapshot) {
    return { outcome: { kind: "skipped", reason: "no_snapshot" } };
  }
  if (!verifier.enabled) {
    return { outcome: { kind: "skipped", reason: "verifier_not_configured" } };
  }

  let outcome: VerifyOutcome;
  try {
    const actualSha = await verifier.computeSha256(snapshot.location);
    if (actualSha.toLowerCase() !== snapshot.sha256.toLowerCase()) {
      outcome = { kind: "failed", reason: "sha256_mismatch" };
    } else {
      const restored = await verifier.testRestore(snapshot.location);
      outcome = restored
        ? { kind: "verified" }
        : { kind: "failed", reason: "restore_failed" };
    }
  } catch (err) {
    outcome = {
      kind: "failed",
      reason: err instanceof Error ? err.message : String(err),
    };
  }

  await store.recordResult(snapshot.id, outcome);
  return { outcome };
}

/** No-op verifier для окружений без сконфигурированного S3/restore. */
export const noopBackupVerifier: BackupVerifier = {
  enabled: false,
  async computeSha256() {
    return "";
  },
  async testRestore() {
    return false;
  },
};
