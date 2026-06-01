import { Skeleton } from "@/components/ui/skeleton";

/**
 * Hotel PMS — состояние загрузки tenant-сегмента (task 12.7, Req 14.14).
 *
 * Next.js показывает этот fallback при навигации между tenant-страницами,
 * пока Server Component грузит данные дольше порога. Skeleton-блоки дают
 * ощущение мгновенного отклика без layout shift.
 */
export default function TenantLoading(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    </div>
  );
}
