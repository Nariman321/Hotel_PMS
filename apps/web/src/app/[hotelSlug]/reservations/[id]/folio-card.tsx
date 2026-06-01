"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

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
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatKzt, type Locale } from "@hotel-pms/shared";

import { addAdHocCharge, reverseCharge } from "../folio-charge-actions";
import { registerPayment, reversePayment } from "../folio-payment-actions";
import { localizeFolioError, type FolioErrorKey } from "../folio-validation";

/**
 * Hotel PMS — карточка Folio (task 6.13, Req 9.13, 9.14).
 *
 * Client Component на карточке Reservation: показывает начисления,
 * оплаты (с методом/временем/пользователем и ссылкой сторно), разбивку
 * оплат по методам и непогашенный остаток (Req 9.13, 9.14). Действия
 * (доступны при writable folio): добавить начисление, зарегистрировать
 * оплату; для HOTEL_OWNER — сторно начисления/оплаты. Серверные экшены
 * проверяют права/балансы и возвращают локализованные ошибки.
 */

export interface FolioChargeView {
  readonly id: string;
  readonly category: string;
  readonly title: string;
  readonly amount: string;
  readonly occurredAt: string;
  readonly isReversal: boolean;
  readonly reversed: boolean;
}

export interface FolioPaymentView {
  readonly id: string;
  readonly method: string;
  readonly amount: string;
  readonly paidAt: string;
  readonly registeredBy: string;
  readonly isReversal: boolean;
  readonly reversed: boolean;
  readonly kaspiReference: string | null;
}

export interface FolioCardProps {
  readonly reservationId: string;
  readonly folioId: string;
  readonly folioState: string;
  readonly writable: boolean;
  readonly canOwnerActions: boolean;
  readonly locale: Locale;
  readonly charges: readonly FolioChargeView[];
  readonly payments: readonly FolioPaymentView[];
  readonly outstanding: string;
  readonly paymentsByMethod: Readonly<Record<string, string>>;
}

const PAYMENT_METHODS = ["CASH", "CARD", "BANK_TRANSFER", "KASPI"] as const;
const CHARGE_CATEGORIES = ["LODGING", "FOOD_BEVERAGE", "OTHER"] as const;

const METHOD_LABEL: Record<string, string> = {
  CASH: "Наличные",
  CARD: "Карта",
  BANK_TRANSFER: "Банк. перевод",
  KASPI: "Kaspi",
};
const CATEGORY_LABEL: Record<string, string> = {
  LODGING: "Проживание",
  FOOD_BEVERAGE: "Еда и напитки",
  OTHER: "Прочее",
};

function kzt(amount: string): string {
  return `${formatKzt(amount)} ₸`;
}

export function FolioCard({
  reservationId,
  folioId,
  folioState,
  writable,
  canOwnerActions,
  locale,
  charges,
  payments,
  outstanding,
  paymentsByMethod,
}: FolioCardProps): JSX.Element {
  const router = useRouter();
  const [chargeOpen, setChargeOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [reversal, setReversal] = useState<{
    kind: "charge" | "payment";
    id: string;
    max: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = (): void => router.refresh();

  return (
    <section aria-labelledby="folio-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="folio-heading"
            className="text-lg font-semibold tracking-tight"
          >
            Счёт (Folio)
          </h2>
          <p className="text-sm text-muted-foreground">
            Состояние: {folioState} · Остаток:{" "}
            <span className="font-medium text-foreground">
              {kzt(outstanding)}
            </span>
          </p>
        </div>
        {writable ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setChargeOpen(true)}>
              + Начисление
            </Button>
            <Button onClick={() => setPaymentOpen(true)}>+ Оплата</Button>
          </div>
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

      {/* Разбивка оплат по методам (Req 9.14) */}
      <div className="flex flex-wrap gap-2">
        {PAYMENT_METHODS.map((m) => (
          <Badge key={m} variant="secondary">
            {METHOD_LABEL[m]}: {kzt(paymentsByMethod[m] ?? "0.00")}
          </Badge>
        ))}
      </div>

      {/* Начисления */}
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">
          Начисления
        </h3>
        {charges.length === 0 ? (
          <p className="text-sm text-muted-foreground">Нет начислений.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Категория</TableHead>
                <TableHead>Название</TableHead>
                <TableHead className="text-right">Сумма</TableHead>
                <TableHead>Когда</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {charges.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    {CATEGORY_LABEL[c.category] ?? c.category}
                  </TableCell>
                  <TableCell className="font-medium">{c.title}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {kzt(c.amount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                    {c.occurredAt}
                  </TableCell>
                  <TableCell className="text-right">
                    {canOwnerActions && !c.isReversal && !c.reversed ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setReversal({
                            kind: "charge",
                            id: c.id,
                            max: c.amount,
                          })
                        }
                      >
                        Сторно
                      </Button>
                    ) : c.reversed ? (
                      <span className="text-xs text-muted-foreground">
                        сторнировано
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Оплаты (Req 9.13) */}
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold text-muted-foreground">Оплаты</h3>
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">Нет оплат.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Метод</TableHead>
                <TableHead className="text-right">Сумма</TableHead>
                <TableHead>Когда</TableHead>
                <TableHead>Пользователь</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    {METHOD_LABEL[p.method] ?? p.method}
                    {p.kaspiReference ? (
                      <span className="ml-1 font-mono text-xs text-muted-foreground">
                        ({p.kaspiReference})
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {kzt(p.amount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                    {p.paidAt}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {p.registeredBy}
                  </TableCell>
                  <TableCell className="text-right">
                    {canOwnerActions && !p.isReversal && !p.reversed ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setReversal({
                            kind: "payment",
                            id: p.id,
                            max: p.amount,
                          })
                        }
                      >
                        Сторно
                      </Button>
                    ) : p.reversed ? (
                      <span className="text-xs text-muted-foreground">
                        сторнировано
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <ChargeDialog
        open={chargeOpen}
        onOpenChange={setChargeOpen}
        folioId={folioId}
        locale={locale}
        pending={pending}
        onSubmit={(payload) => {
          setError(null);
          startTransition(async () => {
            const r = await addAdHocCharge({ folioId, ...payload });
            if (r.ok) {
              setChargeOpen(false);
              refresh();
            } else {
              setError(localizeFolioError(folioErr(r), locale));
            }
          });
        }}
      />

      <PaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        defaultAmount={outstanding}
        locale={locale}
        pending={pending}
        onSubmit={(payload) => {
          setError(null);
          startTransition(async () => {
            const r = await registerPayment({ folioId, ...payload });
            if (r.ok) {
              setPaymentOpen(false);
              refresh();
            } else {
              setError(localizeFolioError(folioErr(r), locale));
            }
          });
        }}
      />

      <ReverseDialog
        open={reversal !== null}
        onOpenChange={(o) => {
          if (!o) setReversal(null);
        }}
        max={reversal?.max ?? "0.00"}
        locale={locale}
        pending={pending}
        onSubmit={(amount, reason) => {
          if (!reversal) return;
          setError(null);
          const target = reversal;
          startTransition(async () => {
            const r =
              target.kind === "charge"
                ? await reverseCharge({ id: target.id, amount, reason })
                : await reversePayment({ id: target.id, amount, reason });
            if (r.ok) {
              setReversal(null);
              refresh();
            } else {
              setError(localizeFolioError(folioErr(r), locale));
            }
          });
        }}
      />
      <span className="sr-only">{reservationId}</span>
    </section>
  );
}

/** Извлекает ключ ошибки из результата folio-экшена. */
function folioErr(r: {
  formError?: FolioErrorKey;
  fieldErrors?: Record<string, FolioErrorKey | undefined>;
}): FolioErrorKey {
  if (r.formError) {
    return r.formError;
  }
  const first = r.fieldErrors ? Object.values(r.fieldErrors)[0] : undefined;
  return first ?? "errors.folioOp.unknown";
}

function ChargeDialog({
  open,
  onOpenChange,
  folioId,
  locale,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  folioId: string;
  locale: Locale;
  pending: boolean;
  onSubmit: (p: {
    title: string;
    category: string;
    amount: string;
    note: string;
  }) => void;
}): JSX.Element {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>("OTHER");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Новое начисление</DialogTitle>
          <DialogDescription>Folio: {folioId.slice(0, 8)}…</DialogDescription>
        </DialogHeader>
        <FormField id="charge-title" label="Название" required>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="charge-category" label="Категория" required>
            <NativeSelect
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CHARGE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="charge-amount" label="Сумма, ₸" required>
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="2500.00"
            />
          </FormField>
        </div>
        <FormField id="charge-note" label="Примечание">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            disabled={pending}
            onClick={() => onSubmit({ title, category, amount, note })}
          >
            Добавить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({
  open,
  onOpenChange,
  defaultAmount,
  locale,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaultAmount: string;
  locale: Locale;
  pending: boolean;
  onSubmit: (p: {
    method: string;
    amount: string;
    kaspiReference: string;
  }) => void;
}): JSX.Element {
  // Req 9.12: предзаполняем сумму непогашенным остатком.
  const [method, setMethod] = useState<string>("CASH");
  const [amount, setAmount] = useState(defaultAmount);
  const [kaspiReference, setKaspiReference] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Регистрация оплаты</DialogTitle>
          <DialogDescription>
            Сумма предзаполнена непогашенным остатком.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="pay-method" label="Метод" required>
            <NativeSelect
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="pay-amount" label="Сумма, ₸" required>
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </FormField>
        </div>
        {method === "KASPI" ? (
          <FormField
            id="pay-kaspi"
            label="Референс Kaspi"
            hint="До 64 символов."
          >
            <Input
              value={kaspiReference}
              onChange={(e) => setKaspiReference(e.target.value)}
              maxLength={64}
            />
          </FormField>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            disabled={pending}
            onClick={() => onSubmit({ method, amount, kaspiReference })}
          >
            Зарегистрировать
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReverseDialog({
  open,
  onOpenChange,
  max,
  locale,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  max: string;
  locale: Locale;
  pending: boolean;
  onSubmit: (amount: string, reason: string) => void;
}): JSX.Element {
  const [amount, setAmount] = useState(max);
  const [reason, setReason] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Сторнирование</DialogTitle>
          <DialogDescription>
            Допустимо частичное сторно, не более {kzt(max)}. Причина
            обязательна.
          </DialogDescription>
        </DialogHeader>
        <FormField id="rev-amount" label="Сумма сторно, ₸" required>
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </FormField>
        <FormField id="rev-reason" label="Причина" required>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button disabled={pending} onClick={() => onSubmit(amount, reason)}>
            Сторнировать
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
