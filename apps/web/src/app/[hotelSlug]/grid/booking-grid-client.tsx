"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { type HousekeepingStatus, type Locale } from "@hotel-pms/shared";

import { createReservation, moveReservation } from "../reservations/actions";
import { walkIn } from "../reservations/walk-in-actions";
import {
  localizeReservationError,
  type ReservationErrorKey,
} from "../reservations/validation";
import {
  searchGuestsAction,
  type GuestSearchResult,
} from "../guests/search-actions";
import { shiftIsoRange } from "./grid-model";
import {
  STATUS_BLOCK_CLASS,
  statusLabel,
  type ReservationStatus,
} from "./status-style";

/**
 * Hotel PMS — интерактивный слой Booking_Grid (task 4.7, Req 4.5, 4.6,
 * 5.14, 10.6).
 *
 * Client Component поверх данных, подготовленных Server Component'ом
 * (`page.tsx`). Возможности:
 *   - виртуализация строк Room через `@tanstack/react-virtual` (плавный
 *     рендер при большом числе номеров, Req 4.11/4.12);
 *   - цветовая кодировка Reservation_Status (Req 4.5) + индикатор
 *     PROVISIONAL «ожидает подтверждения» (Req 5.14);
 *   - индикатор Housekeeping_Status у каждого Room (Req 10.6);
 *   - выделение пустой ячейки (клик) → форма создания Reservation с
 *     предзаполненными Room и датами (Req 4.6); подтверждение —
 *     `createReservation` (task 4.1) с выбором гостя через поиск (3.5).
 *
 * Drag-and-drop переноса броней — отдельная задача 4.8.
 */

export interface GridBlockView {
  readonly id: string;
  readonly status: string;
  readonly startIndex: number;
  readonly span: number;
  readonly guestName: string;
  readonly checkInIso: string;
  readonly checkOutIso: string;
}

export interface GridRowView {
  readonly roomId: string;
  readonly roomLabel: string;
  readonly housekeepingStatus: HousekeepingStatus;
  readonly blocks: readonly GridBlockView[];
}

export interface BookingGridClientProps {
  readonly slug: string;
  readonly locale: Locale;
  readonly columns: readonly string[];
  readonly rows: readonly GridRowView[];
  /** Параметры окна для long-polling (task 4.9). */
  readonly startIso: string;
  readonly span: number;
  /** Сегодня в TZ тенанта — для walk-in (task 5.7, Req 16.2). */
  readonly todayIso: string;
}

const HK_LABEL: Record<HousekeepingStatus, string> = {
  CLEAN: "Чистый",
  DIRTY: "Грязный",
  INSPECTED: "Проверен",
  OUT_OF_ORDER: "Не в строю",
};

const HK_VARIANT: Record<
  HousekeepingStatus,
  "success" | "warning" | "secondary" | "destructive"
> = {
  CLEAN: "success",
  DIRTY: "warning",
  INSPECTED: "secondary",
  OUT_OF_ORDER: "destructive",
};

const ROW_HEIGHT = 44;
const COL_WIDTH = 64;
const LABEL_WIDTH = 200;

function shortCol(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}.${m}`;
}

/** Множество занятых индексов колонок в строке (для пустых-ячеек). */
function occupiedSet(blocks: readonly GridBlockView[]): Set<number> {
  const s = new Set<number>();
  for (const b of blocks) {
    for (let i = b.startIndex; i < b.startIndex + b.span; i += 1) {
      s.add(i);
    }
  }
  return s;
}

export function BookingGridClient({
  slug,
  locale,
  columns,
  rows,
  startIso,
  span,
  todayIso,
}: BookingGridClientProps): JSX.Element {
  const router = useRouter();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{
    roomId: string;
    roomLabel: string;
    checkInIso: string;
    checkOutIso: string;
  } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moving, startMove] = useTransition();

  // Long-polling (task 4.9, Req 4.10/10.7/17.21): каждые 5 секунд
  // спрашиваем `/api/grid` с If-None-Match; при смене ETag — refresh.
  useEffect(() => {
    let cancelled = false;
    let lastEtag: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async (): Promise<void> => {
      try {
        const res = await fetch(
          `/api/grid?slug=${encodeURIComponent(slug)}&span=${span}&start=${startIso}`,
          {
            headers: lastEtag ? { "If-None-Match": `"${lastEtag}"` } : {},
            cache: "no-store",
          },
        );
        if (cancelled) {
          return;
        }
        if (res.status === 200) {
          const data = (await res.json()) as { etag?: string };
          if (lastEtag !== null && data.etag && data.etag !== lastEtag) {
            // Состояние сетки изменилось — подтягиваем свежий RSC.
            router.refresh();
          }
          lastEtag = data.etag ?? lastEtag;
        }
        // 304 → без изменений, ничего не делаем.
      } catch {
        // Сетевые сбои опроса игнорируем — повторим на следующем тике.
      } finally {
        if (!cancelled) {
          timer = setTimeout(() => void poll(), 5000);
        }
      }
    };

    timer = setTimeout(() => void poll(), 5000);
    return () => {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [slug, span, startIso, router]);

  // Сенсоры: указатель + клавиатура (Req 4.8 — поддержка клавиатуры).
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const gridWidth = LABEL_WIDTH + columns.length * COL_WIDTH;

  const onEmptyCellClick = (row: GridRowView, colIndex: number): void => {
    // Предзаполняем 1 ночь: checkIn = выбранная дата, checkOut = +1 день.
    const checkInIso = columns[colIndex]!;
    const nextIso = columns[colIndex + 1] ?? isoPlusOneDay(checkInIso);
    setDraft({
      roomId: row.roomId,
      roomLabel: row.roomLabel,
      checkInIso,
      checkOutIso: nextIso,
    });
  };

  /**
   * Drag-end (Req 4.7/4.8): дроп-цель кодирует `roomId` и индекс
   * колонки. Считаем сдвиг дат относительно исходного блока, вызываем
   * `moveReservation`. При ошибке/конфликте показываем локализованное
   * сообщение и НЕ меняем UI (откат — данные не перерисовываются до
   * успеха; на успехе `router.refresh()` подтягивает новое состояние).
   */
  const onDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over) {
      return;
    }
    const activeData = active.data.current as
      | {
          blockId: string;
          roomId: string;
          checkInIso: string;
          checkOutIso: string;
          startIndex: number;
        }
      | undefined;
    const overData = over.data.current as
      | { roomId: string; colIndex: number }
      | undefined;
    if (!activeData || !overData) {
      return;
    }

    // Сдвиг = разница индексов колонок (целевая колонка - стартовая).
    const deltaDays = overData.colIndex - activeData.startIndex;
    if (deltaDays === 0 && activeData.roomId === overData.roomId) {
      return; // no-op перенос.
    }

    const shifted = shiftIsoRange(
      activeData.checkInIso,
      activeData.checkOutIso,
      deltaDays,
    );

    setMoveError(null);
    startMove(async () => {
      const result = await moveReservation({
        id: activeData.blockId,
        roomId: overData.roomId,
        checkInDate: shifted.checkInIso,
        checkOutDate: shifted.checkOutIso,
      });
      if (result.ok) {
        router.refresh();
      } else {
        const key: ReservationErrorKey =
          result.formError ?? "errors.reservation.unknown";
        // Req 4.8: блок остаётся на исходной позиции (UI не менялся),
        // показываем локализованную ошибку.
        setMoveError(localizeReservationError(key, locale));
      }
    });
  };

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex flex-col gap-2">
        {moving ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Переносим бронь…
          </p>
        ) : null}
        <div
          ref={scrollRef}
          className="relative max-h-[70vh] w-full overflow-auto rounded-md border"
        >
          {/* Header row (sticky) */}
          <div
            className="sticky top-0 z-20 flex border-b bg-muted/60 backdrop-blur"
            style={{ width: gridWidth }}
          >
            <div
              className="sticky left-0 z-10 shrink-0 border-r bg-muted/60 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              style={{ width: LABEL_WIDTH }}
            >
              Номер
            </div>
            {columns.map((iso) => (
              <div
                key={iso}
                className="shrink-0 px-1 py-2 text-center text-xs font-medium text-muted-foreground"
                style={{ width: COL_WIDTH }}
              >
                {shortCol(iso)}
              </div>
            ))}
          </div>

          {/* Virtualized rows */}
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              width: gridWidth,
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vItem) => {
              const row = rows[vItem.index]!;
              const occupied = occupiedSet(row.blocks);
              return (
                <div
                  key={row.roomId}
                  className="absolute left-0 flex border-b"
                  style={{
                    top: vItem.start,
                    height: ROW_HEIGHT,
                    width: gridWidth,
                  }}
                >
                  {/* Room label + housekeeping indicator (Req 10.6) */}
                  <div
                    className="sticky left-0 z-10 flex shrink-0 items-center justify-between gap-2 border-r bg-background px-3"
                    style={{ width: LABEL_WIDTH }}
                  >
                    <span className="truncate text-sm font-medium">
                      {row.roomLabel}
                    </span>
                    <Badge
                      variant={HK_VARIANT[row.housekeepingStatus]}
                      aria-label={`Статус уборки: ${HK_LABEL[row.housekeepingStatus]}`}
                    >
                      {HK_LABEL[row.housekeepingStatus]}
                    </Badge>
                  </div>

                  {/* Cells */}
                  <RowCells
                    row={row}
                    columns={columns}
                    occupied={occupied}
                    locale={locale}
                    slug={slug}
                    onEmptyClick={(colIndex) => onEmptyCellClick(row, colIndex)}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {draft ? (
          <CreateReservationDialog
            open
            slug={slug}
            locale={locale}
            draft={draft}
            todayIso={todayIso}
            onClose={() => setDraft(null)}
          />
        ) : null}

        {moveError ? (
          <Dialog open onOpenChange={() => setMoveError(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Не удалось перенести бронь</DialogTitle>
                <DialogDescription>{moveError}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setMoveError(null)}>
                  Понятно
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
    </DndContext>
  );
}

function isoPlusOneDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const ms = Date.UTC(y!, m! - 1, d!) + 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function RowCells({
  row,
  columns,
  occupied,
  locale,
  slug,
  onEmptyClick,
}: {
  row: GridRowView;
  columns: readonly string[];
  occupied: Set<number>;
  locale: Locale;
  slug: string;
  onEmptyClick: (colIndex: number) => void;
}): JSX.Element {
  const sorted = [...row.blocks].sort((a, b) => a.startIndex - b.startIndex);
  const cells: JSX.Element[] = [];
  let col = 0;
  let bi = 0;

  while (col < columns.length) {
    const block = sorted[bi];
    if (block && block.startIndex === col) {
      cells.push(
        <DraggableBlock
          key={`b-${block.id}`}
          block={block}
          roomId={row.roomId}
          locale={locale}
          slug={slug}
        />,
      );
      col += block.span;
      bi += 1;
    } else {
      const here = col;
      const isOccupied = occupied.has(here);
      cells.push(
        <DroppableCell
          key={`e-${here}`}
          roomId={row.roomId}
          colIndex={here}
          dateIso={columns[here]!}
          disabled={isOccupied}
          onClick={() => onEmptyClick(here)}
        />,
      );
      col += 1;
    }
  }
  return <>{cells}</>;
}

/** Draggable блок Reservation (Req 4.7 перенос; клавиатура — Req 4.8). */
function DraggableBlock({
  block,
  roomId,
  locale,
  slug,
}: {
  block: GridBlockView;
  roomId: string;
  locale: Locale;
  slug: string;
}): JSX.Element {
  const status = block.status as ReservationStatus;
  const draggable = status !== "CHECKED_OUT" && status !== "CANCELLED";
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: `block-${block.id}`,
      disabled: !draggable,
      data: {
        blockId: block.id,
        roomId,
        checkInIso: block.checkInIso,
        checkOutIso: block.checkOutIso,
        startIndex: block.startIndex,
      },
    });

  const style: React.CSSProperties = {
    width: block.span * COL_WIDTH,
    transform: transform
      ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
      : undefined,
    opacity: isDragging ? 0.6 : 1,
    zIndex: isDragging ? 30 : undefined,
    cursor: draggable ? "grab" : "default",
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex h-full shrink-0 items-center px-1"
      {...(draggable ? listeners : {})}
      {...attributes}
    >
      <span
        className={`flex h-8 w-full items-center truncate rounded px-2 text-xs font-medium ${
          STATUS_BLOCK_CLASS[status] ?? "bg-muted"
        }`}
        title={`${block.guestName} — ${statusLabel(status, locale)}`}
      >
        {status === "PROVISIONAL" ? "⏳ " : ""}
        {block.guestName || statusLabel(status, locale)}
        {/* Прямая ссылка на карточку — отдельной кнопкой, чтобы не
            конфликтовать с drag-листенерами на контейнере. */}
        <a
          href={`/${slug}/reservations/${block.id}`}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="ml-auto pl-1 underline-offset-2 hover:underline"
          aria-label="Открыть карточку брони"
        >
          ↗
        </a>
      </span>
    </div>
  );
}

/** Droppable пустая ячейка: цель переноса (Req 4.7) + создание (Req 4.6). */
function DroppableCell({
  roomId,
  colIndex,
  dateIso,
  disabled,
  onClick,
}: {
  roomId: string;
  colIndex: number;
  dateIso: string;
  disabled: boolean;
  onClick: () => void;
}): JSX.Element {
  const { setNodeRef, isOver } = useDroppable({
    id: `cell-${roomId}-${colIndex}`,
    data: { roomId, colIndex },
    disabled,
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      aria-label={`Создать бронь, ${dateIso}`}
      className={`h-full shrink-0 border-l border-dashed text-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        isOver
          ? "border-primary bg-primary/20"
          : "border-transparent hover:border-primary/40 hover:bg-accent"
      }`}
      style={{ width: COL_WIDTH }}
    >
      +
    </button>
  );
}

interface CreateReservationDialogProps {
  readonly open: boolean;
  readonly slug: string;
  readonly locale: Locale;
  readonly draft: {
    roomId: string;
    roomLabel: string;
    checkInIso: string;
    checkOutIso: string;
  };
  readonly todayIso: string;
  readonly onClose: () => void;
}

function CreateReservationDialog({
  open,
  slug,
  locale,
  draft,
  todayIso,
  onClose,
}: CreateReservationDialogProps): JSX.Element {
  const [checkIn, setCheckIn] = useState(draft.checkInIso);
  const [checkOut, setCheckOut] = useState(draft.checkOutIso);
  const [guestsCount, setGuestsCount] = useState("1");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly GuestSearchResult[]>([]);
  const [selectedGuest, setSelectedGuest] = useState<GuestSearchResult | null>(
    null,
  );
  const [asWalkIn, setAsWalkIn] = useState(draft.checkInIso === todayIso);
  const [error, setError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [submitting, startSubmit] = useTransition();

  // Walk-in возможен только когда заезд = сегодня в TZ тенанта (Req 16.2).
  const walkInEligible = checkIn === todayIso;

  const runSearch = (): void => {
    const q = query.trim();
    if (q.length === 0) {
      return;
    }
    startSearch(async () => {
      const res = await searchGuestsAction({ query: q, page: 1, pageSize: 10 });
      setResults(res.ok ? res.items : []);
    });
  };

  const submit = (): void => {
    setError(null);
    if (!selectedGuest) {
      setError("Выберите гостя для брони.");
      return;
    }
    startSubmit(async () => {
      const useWalkIn = asWalkIn && walkInEligible;
      const result = useWalkIn
        ? await walkIn({
            guestId: selectedGuest.id,
            roomId: draft.roomId,
            checkOutDate: checkOut,
            guestsCount,
            confirmHousekeeping: true,
          })
        : await createReservation({
            roomId: draft.roomId,
            guestId: selectedGuest.id,
            checkInDate: checkIn,
            checkOutDate: checkOut,
            guestsCount,
            notes: "",
          });
      if (result.ok) {
        onClose();
        // Серверный revalidatePath обновит RSC при следующей навигации;
        // для немедленного отражения перезагружаем страницу сетки.
        window.location.assign(`/${slug}/grid`);
      } else {
        const key: ReservationErrorKey =
          ("formError" in result && result.formError) ||
          ("fieldErrors" in result
            ? (Object.values(result.fieldErrors)[0] as ReservationErrorKey)
            : undefined) ||
          "errors.reservation.unknown";
        setError(localizeReservationError(key, locale));
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Новая бронь — {draft.roomLabel}</DialogTitle>
          <DialogDescription>
            Выберите гостя и подтвердите даты. Стоимость рассчитывается
            отдельно.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="grid-checkin" label="Заезд" required>
              <Input
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
              />
            </FormField>
            <FormField id="grid-checkout" label="Выезд" required>
              <Input
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </FormField>
            <FormField id="grid-guests" label="Гостей" required>
              <Input
                type="number"
                min={1}
                max={10}
                value={guestsCount}
                onChange={(e) => setGuestsCount(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-end gap-2">
              <FormField
                id="grid-guest-search"
                label="Гость"
                className="flex-1"
              >
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Поиск по ФИО или телефону"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      runSearch();
                    }
                  }}
                />
              </FormField>
              <Button
                type="button"
                variant="secondary"
                onClick={runSearch}
                disabled={searching}
              >
                Найти
              </Button>
            </div>

            {selectedGuest ? (
              <p className="rounded-md border bg-accent px-3 py-2 text-sm">
                Выбран: {selectedGuest.lastName} {selectedGuest.firstName}
                {selectedGuest.phone ? ` · ${selectedGuest.phone}` : ""}
              </p>
            ) : results.length > 0 ? (
              <ul className="max-h-40 overflow-auto rounded-md border">
                {results.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedGuest(g)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent"
                    >
                      <span>
                        {g.lastName} {g.firstName}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {g.phone ?? ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          {walkInEligible ? (
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={asWalkIn}
                onChange={(e) => setAsWalkIn(e.target.checked)}
                className="h-4 w-4 rounded border-input"
              />
              Заселить сразу (walk-in)
            </label>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="button" onClick={submit} disabled={submitting}>
            {submitting
              ? "Создаём…"
              : asWalkIn && walkInEligible
                ? "Заселить (walk-in)"
                : "Создать бронь"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
