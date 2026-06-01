/**
 * Hotel PMS — Prisma-backed store для `backup-verify` (task 14.4,
 * Req 20.8). BackupSnapshotMeta — глобальная таблица (RLS нет), читаем/
 * пишем через глобальный `prisma`.
 */

import { prisma } from "@hotel-pms/db";

import type {
  BackupSnapshot,
  BackupStore,
  VerifyOutcome,
} from "./backupVerify.js";

export function prismaBackupStore(): BackupStore {
  return {
    async latestSnapshot(): Promise<BackupSnapshot | null> {
      const row = await prisma.backupSnapshotMeta.findFirst({
        where: { status: "CREATED" },
        orderBy: { createdAt: "desc" },
        select: { id: true, sha256: true, location: true },
      });
      return row
        ? { id: row.id, sha256: row.sha256, location: row.location }
        : null;
    },

    async recordResult(id: string, outcome: VerifyOutcome): Promise<void> {
      // skipped не меняет статус снапшота (нечего записывать).
      if (outcome.kind === "skipped") {
        return;
      }
      await prisma.backupSnapshotMeta.update({
        where: { id },
        data: {
          status: outcome.kind === "verified" ? "VERIFIED" : "FAILED",
          finishedAt: new Date(),
          notes:
            outcome.kind === "failed"
              ? outcome.reason.slice(0, 1000)
              : "verified",
        },
      });
    },
  };
}
