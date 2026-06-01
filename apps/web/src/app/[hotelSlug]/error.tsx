"use client";

import { useEffect } from "react";

import { RetryBlock } from "@/components/ui/retry-block";

/**
 * Hotel PMS — error boundary tenant-сегмента (task 12.7, Req 14.15).
 *
 * Ловит ошибки рендера/загрузки tenant-страниц, показывает локализованный
 * блок с действием «Повторить» (`reset`), сохраняя контекст экрана.
 */
export default function TenantError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}): JSX.Element {
  useEffect(() => {
    // Логируем для наблюдаемости (Sentry подключается в фазе 17).
    console.error("[tenant:error]", error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl py-8">
      <RetryBlock onRetry={reset} />
    </div>
  );
}
