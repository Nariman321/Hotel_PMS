"use client";

import { Button } from "@/components/ui/button";

/**
 * Hotel PMS — блок ошибки загрузки с повтором (task 12.7, Req 14.15).
 *
 * Используется в `error.tsx` сегментов: показывает локализованное
 * сообщение об ошибке и видимое действие повторной попытки, не теряя
 * контекст экрана (Req 14.15). `reset` — стандартный коллбэк Next.js
 * error boundary; если не передан, перезагружает маршрут через
 * `location.reload()`.
 */
export interface RetryBlockProps {
  readonly title?: string;
  readonly message?: string;
  readonly retryLabel?: string;
  readonly onRetry?: () => void;
}

export function RetryBlock({
  title = "Не удалось загрузить данные",
  message = "Произошла ошибка при загрузке. Попробуйте ещё раз.",
  retryLabel = "Повторить",
  onRetry,
}: RetryBlockProps): JSX.Element {
  const retry = (): void => {
    if (onRetry) {
      onRetry();
    } else if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-6"
    >
      <div>
        <p className="font-medium text-destructive">{title}</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <Button type="button" variant="outline" onClick={retry}>
        {retryLabel}
      </Button>
    </div>
  );
}
