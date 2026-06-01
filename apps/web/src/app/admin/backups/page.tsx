import type { Metadata } from "next";
import { cookies } from "next/headers";

import { prisma } from "@hotel-pms/db";
import { DEFAULT_TZ, formatDateTime } from "@hotel-pms/shared";

import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LOCALE_COOKIE_NAME, parseLocaleCookie } from "@/lib/preferences";
import { requireRole } from "@/lib/require-role";

import { BackupsFilter } from "./backups-filter";
import {
  backupStatusLabel,
  defaultRange,
  formatBytes,
  localizeBackupError,
  validateBackupFilter,
  type BackupStatus,
} from "./validation";

/**
 * Hotel PMS — страница `/admin/backups` (task 16.6, Req 20.11).
 *
 * Server Component: SUPER_ADMIN видит журнал операций резервного
 * копирования и тестовых восстановлений (`BackupSnapshotMeta`) с
 * фильтрацией по диапазону дат (≤365 дней) и результату (SUCCESS /
 * FAILURE / ALL). BackupSnapshotMeta — глобальная таблица (RLS нет),
 * читаем глобальным `prisma`. Guard повторяет layout (SUPER_ADMIN).
 *
 * SUCCESS = статусы CREATED|VERIFIED, FAILURE = FAILED (см. validation).
 */
export const metadata: Metadata = {
  title: "Hotel PMS — Резервные копии",
};

export const dynamic = "force-dynamic";

interface PageProps {
  readonly searchParams?: {
    readonly from?: string;
    readonly to?: string;
    readonly result?: string;
  };
}

const STATUS_BADGE: Record<
  BackupStatus,
  "success" | "secondary" | "destructive"
> = {
  CREATED: "secondary",
  VERIFIED: "success",
  FAILED: "destructive",
};

export default async function AdminBackupsPage({
  searchParams,
}: PageProps): Promise<JSX.Element> {
  await requireRole("SUPER_ADMIN").global();
  const locale = parseLocaleCookie(cookies().get(LOCALE_COOKIE_NAME)?.value);

  const todayIso = new Date().toISOString().slice(0, 10);
  const fallback = defaultRange(todayIso);

  const validation = validateBackupFilter({
    fromIso: searchParams?.from,
    toIso: searchParams?.to,
    result: searchParams?.result,
    todayIso,
  });

  return (
    <section aria-labelledby="backups-heading" className="flex flex-col gap-4">
      <div>
        <h1
          id="backups-heading"
          className="text-2xl font-semibold tracking-tight"
        >
          Резервные копии
        </h1>
        <p className="text-sm text-muted-foreground">
          Журнал создания резервных копий и тестовых восстановлений (≤365 дней).
        </p>
      </div>

      <BackupsFilter
        basePath="/admin/backups"
        defaultFrom={fallback.fromIso}
        defaultTo={fallback.toIso}
      />

      {!validation.ok ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {localizeBackupError(validation.error, locale)}
        </p>
      ) : (
        <BackupsTable
          fromIso={validation.filter.fromIso}
          toIso={validation.filter.toIso}
          statuses={validation.filter.statuses}
          locale={locale}
        />
      )}
    </section>
  );
}

async function BackupsTable({
  fromIso,
  toIso,
  statuses,
  locale,
}: {
  fromIso: string;
  toIso: string;
  statuses: readonly BackupStatus[];
  locale: ReturnType<typeof parseLocaleCookie>;
}): Promise<JSX.Element> {
  // Диапазон [from 00:00, to+1d 00:00) в UTC — включительно по дате конца.
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const gte = new Date(Date.UTC(fy!, fm! - 1, fd!));
  const ltExclusive = new Date(Date.UTC(ty!, tm! - 1, td! + 1));

  const rows = await prisma.backupSnapshotMeta.findMany({
    where: {
      createdAt: { gte, lt: ltExclusive },
      ...(statuses.length > 0 ? { status: { in: [...statuses] } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true,
      createdAt: true,
      finishedAt: true,
      sizeBytes: true,
      sha256: true,
      location: true,
      encryptedAtRest: true,
      status: true,
      notes: true,
    },
  });

  if (rows.length === 0) {
    return (
      <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
        Нет операций резервного копирования за выбранный период.
      </p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Создан</TableHead>
          <TableHead>Завершён</TableHead>
          <TableHead>Размер</TableHead>
          <TableHead>SHA-256</TableHead>
          <TableHead>Шифр.</TableHead>
          <TableHead>Результат</TableHead>
          <TableHead>Примечание</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="whitespace-nowrap font-mono text-xs">
              {formatDateTime(r.createdAt, DEFAULT_TZ)}
            </TableCell>
            <TableCell className="whitespace-nowrap font-mono text-xs">
              {r.finishedAt ? formatDateTime(r.finishedAt, DEFAULT_TZ) : "—"}
            </TableCell>
            <TableCell className="whitespace-nowrap text-xs">
              {formatBytes(Number(r.sizeBytes))}
            </TableCell>
            <TableCell
              className="max-w-[10rem] truncate font-mono text-xs"
              title={r.sha256}
            >
              {r.sha256.slice(0, 12)}…
            </TableCell>
            <TableCell className="text-xs">
              {r.encryptedAtRest ? "AES-256" : "—"}
            </TableCell>
            <TableCell>
              <Badge variant={STATUS_BADGE[r.status as BackupStatus]}>
                {backupStatusLabel(r.status as BackupStatus, locale)}
              </Badge>
            </TableCell>
            <TableCell
              className="max-w-[16rem] truncate text-xs"
              title={r.notes ?? ""}
            >
              {r.notes ?? "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
