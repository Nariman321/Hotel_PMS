import "server-only";

import { createHash } from "node:crypto";

import { prisma, Prisma } from "@hotel-pms/db";

/**
 * Hotel PMS — Idempotency-Key helper (task 4.1, design.md §7.3).
 *
 * Для критичных мутаций (createReservation, регистрация оплаты, walk-in,
 * Booking_Engine submit) клиент передаёт `Idempotency-Key` (UUID v4).
 * Повторный вызов с тем же ключом и той же полезной нагрузкой ДОЛЖЕН
 * вернуть первый результат, не выполняя операцию повторно (Req для 4.1:
 * «повторный вызов с тем же ключом возвращает первый результат»).
 *
 * Хранилище. `IdempotencyKey` — глобальная таблица (RLS нет, design.md
 * §4.4), доступ через глобальный `prisma`. Связка `(tenantId, scope,
 * key)` уникальна; дополнительно `key` уникален глобально (см.
 * schema.prisma) — это защищает от коллизии ключей между тенантами.
 *
 * TTL. `expiresAt = createdAt + 24h`; worker `idempotency-cleanup`
 * (task 14.6) удаляет просроченные записи. До истечения запись хранит
 * сериализованный ответ и хэш запроса.
 *
 * Семантика результата:
 *   - первый вызов: выполняем `fn`, сохраняем `{ requestHash, response }`,
 *     возвращаем `{ replayed: false, value }`.
 *   - повтор с тем же ключом и тем же `requestHash`: возвращаем
 *     сохранённый ответ `{ replayed: true, value }` БЕЗ выполнения `fn`.
 *   - повтор с тем же ключом, но ДРУГИМ `requestHash`: конфликт
 *     `{ conflict: true }` (HTTP 409 семантика) — тот же ключ нельзя
 *     переиспользовать для другого запроса.
 *
 * Гонка двух параллельных первых вызовов. Между `findUnique` и `create`
 * возможна гонка: оба не нашли запись, оба выполнили `fn`, второй
 * `create` упадёт на unique `key`. Мы ловим P2002 и перечитываем
 * сохранённый ответ — наружу отдаём его как `replayed`. Это означает,
 * что в редком случае гонки `fn` может выполниться дважды; для операций,
 * критичных к этому (создание Reservation), вызывающий код выполняет
 * `fn` ВНУТРИ собственной транзакции с уникальными ограничениями
 * (EXCLUDE constraint), поэтому вторая физическая операция всё равно
 * будет отклонена БД. Полное устранение гонки (advisory-lock по ключу)
 * — возможное усиление в фазе нагрузочного тестирования.
 */

/** Стабильная JSON-сериализация (ключи объектов отсортированы). */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return entries.reduce<Record<string, unknown>>((acc, [k, v]) => {
      acc[k] = sortValue(v);
      return acc;
    }, {});
  }
  return value;
}

/** SHA-256 hex от стабильно сериализованного запроса. */
export function hashRequest(requestBody: unknown): string {
  return createHash("sha256")
    .update(stableStringify(requestBody))
    .digest("hex");
}

/** TTL ключа идемпотентности — 24 часа. */
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** Результат `withIdempotency`. */
export type IdempotencyOutcome<T> =
  | { readonly conflict: true }
  | { readonly conflict: false; readonly replayed: boolean; readonly value: T };

/**
 * Выполняет `fn` ровно один раз для данного `(tenantId, scope, key)`.
 *
 * @param opts.key     UUID v4 из заголовка `Idempotency-Key`.
 * @param opts.scope   логическое имя операции (например, `reservation:create`).
 * @param opts.tenantId tenant UUID (или `null` для глобальных операций).
 * @param opts.request полезная нагрузка для вычисления `requestHash`.
 * @param fn           операция; её результат сериализуется в ответ.
 */
export async function withIdempotency<T>(
  opts: {
    readonly key: string;
    readonly scope: string;
    readonly tenantId: string | null;
    readonly request: unknown;
  },
  fn: () => Promise<T>,
): Promise<IdempotencyOutcome<T>> {
  const requestHash = hashRequest(opts.request);

  const existing = await prisma.idempotencyKey.findUnique({
    where: { key: opts.key },
    select: { requestHash: true, responseJson: true },
  });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      return { conflict: true };
    }
    return {
      conflict: false,
      replayed: true,
      value: existing.responseJson as T,
    };
  }

  const value = await fn();

  try {
    await prisma.idempotencyKey.create({
      data: {
        key: opts.key,
        tenantId: opts.tenantId,
        scope: opts.scope,
        requestHash,
        responseJson: value as Prisma.InputJsonValue,
        statusCode: 200,
        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
      },
    });
  } catch (err) {
    // Гонка двух первых вызовов: второй create упал на unique `key`.
    // Перечитываем сохранённый ответ и отдаём как replayed.
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      const raced = await prisma.idempotencyKey.findUnique({
        where: { key: opts.key },
        select: { requestHash: true, responseJson: true },
      });
      if (raced) {
        if (raced.requestHash !== requestHash) {
          return { conflict: true };
        }
        return {
          conflict: false,
          replayed: true,
          value: raced.responseJson as T,
        };
      }
    }
    throw err;
  }

  return { conflict: false, replayed: false, value };
}
