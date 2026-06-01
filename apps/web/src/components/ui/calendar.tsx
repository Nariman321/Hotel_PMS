"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

/**
 * Hotel PMS — Calendar (shadcn/ui-стиль, task 12.1, Req 14.1, 14.11).
 *
 * Лёгкий месячный date-picker без внешних зависимостей (react-day-picker
 * не тянем — проект использует нативные `<input type="date">` в формах,
 * этот компонент нужен для богатых UI вроде выбора диапазона дат). Даты —
 * ISO `YYYY-MM-DD`. Полная навигация с клавиатуры: ячейки — кнопки.
 */
export interface CalendarProps {
  /** Выбранная дата ISO `YYYY-MM-DD` или null. */
  readonly selected?: string | null;
  /** Колбэк выбора даты (ISO). */
  readonly onSelect?: (iso: string) => void;
  /** Месяц для отображения по умолчанию (ISO любой день месяца). */
  readonly defaultMonth?: string;
  readonly className?: string;
}

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];

function toIso(y: number, m: number, d: number): string {
  const mm = String(m + 1).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  return `${y}-${mm}-${dd}`;
}

export function Calendar({
  selected,
  onSelect,
  defaultMonth,
  className,
}: CalendarProps): JSX.Element {
  const initial =
    defaultMonth ?? selected ?? new Date().toISOString().slice(0, 10);
  const [y0, m0] = initial.split("-").map(Number);
  const [view, setView] = React.useState({ year: y0, month: (m0 ?? 1) - 1 });

  const firstDay = new Date(Date.UTC(view.year, view.month, 1));
  // День недели первого числа (Пн=0..Вс=6).
  const startWeekday = (firstDay.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(
    Date.UTC(view.year, view.month + 1, 0),
  ).getUTCDate();

  const cells: Array<number | null> = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);

  const prevMonth = (): void => {
    setView((v) =>
      v.month === 0
        ? { year: v.year - 1, month: 11 }
        : { year: v.year, month: v.month - 1 },
    );
  };
  const nextMonth = (): void => {
    setView((v) =>
      v.month === 11
        ? { year: v.year + 1, month: 0 }
        : { year: v.year, month: v.month + 1 },
    );
  };

  return (
    <div className={cn("w-fit rounded-md border bg-popover p-3", className)}>
      <div className="mb-2 flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={prevMonth}
          aria-label="Предыдущий месяц"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium" aria-live="polite">
          {MONTHS[view.month]} {view.year}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={nextMonth}
          aria-label="Следующий месяц"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1">
            {w}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (d === null) {
            return <span key={`e-${i}`} />;
          }
          const iso = toIso(view.year, view.month, d);
          const isSelected = selected === iso;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onSelect?.(iso)}
              aria-pressed={isSelected}
              className={cn(
                "flex h-9 w-9 items-center justify-center rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                isSelected
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-accent",
              )}
            >
              {d}
            </button>
          );
        })}
      </div>
    </div>
  );
}
