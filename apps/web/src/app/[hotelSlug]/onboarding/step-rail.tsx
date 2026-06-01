import type { Route } from "next";
import Link from "next/link";

import { cn } from "@/lib/cn";

import {
  ONBOARDING_STEPS,
  type OnboardingStepKey,
  type SetupProgress,
  isStepReachable,
  stepStatus,
} from "./steps";

/**
 * Hotel PMS — рейл прогресса Onboarding_Wizard (task 9.1, Req 18.3,
 * 18.17).
 *
 * Server Component (без интерактива): отрисовывает пять шагов с их
 * статусом (done / current / locked). Завершённые шаги — ссылки для
 * пересмотра (`isStepReachable`), будущие незавершённые — заблокированы
 * (`aria-disabled`), чтобы пользователь не перепрыгивал последовательность
 * (Req 18.3). Иконки-статусы снабжены текстовой альтернативой (Req 18.17,
 * 14.11). Адаптив: горизонтальный скролл на MOBILE, вертикальный список
 * на TABLET+ не требуется — рейл компактный.
 */
export interface StepRailProps {
  readonly slug: string;
  readonly progress: SetupProgress;
  readonly current: OnboardingStepKey;
}

function statusLabel(status: "done" | "current" | "locked"): string {
  switch (status) {
    case "done":
      return "завершён";
    case "current":
      return "текущий шаг";
    case "locked":
      return "недоступен";
  }
}

function statusMark(status: "done" | "current" | "locked"): string {
  switch (status) {
    case "done":
      return "✓";
    case "current":
      return "●";
    case "locked":
      return "○";
  }
}

export function StepRail({
  slug,
  progress,
  current,
}: StepRailProps): JSX.Element {
  return (
    <nav aria-label="Шаги настройки" className="w-full">
      <ol className="flex flex-wrap gap-2 sm:gap-3">
        {ONBOARDING_STEPS.map((step) => {
          const status = stepStatus(progress, step.key, current);
          const reachable = isStepReachable(progress, step.key);
          const href = `/${slug}/onboarding?step=${step.key}` as Route;

          const inner = (
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  status === "done" &&
                    "border-primary bg-primary text-primary-foreground",
                  status === "current" && "border-primary text-primary",
                  status === "locked" &&
                    "border-muted-foreground/40 text-muted-foreground",
                )}
              >
                {statusMark(status)}
              </span>
              <span className="flex flex-col text-left">
                <span className="text-xs text-muted-foreground">
                  Шаг {step.order}
                </span>
                <span className="text-sm font-medium">{step.title}</span>
              </span>
            </span>
          );

          const baseClass = cn(
            "min-h-[44px] rounded-md border px-3 py-2 transition-colors",
            status === "current" ? "border-primary bg-accent" : "border-border",
          );

          return (
            <li key={step.key}>
              {reachable ? (
                <Link
                  href={href}
                  aria-current={status === "current" ? "step" : undefined}
                  className={cn(
                    baseClass,
                    "block hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  )}
                >
                  {inner}
                  <span className="sr-only"> — {statusLabel(status)}</span>
                </Link>
              ) : (
                <div
                  aria-disabled="true"
                  className={cn(baseClass, "block opacity-60")}
                >
                  {inner}
                  <span className="sr-only"> — {statusLabel(status)}</span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
