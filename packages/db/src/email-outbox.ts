/**
 * Hotel PMS — транзакционный outbox для писем (task 10.1, Req 19.2, 19.3,
 * 19.6).
 *
 * `enqueueEmail(tx, input)` пишет строку `EmailOutbox` через ПЕРЕДАННЫЙ
 * транзакционный клиент `tx` — то есть в той же транзакции, что и
 * бизнес-операция, которая инициировала письмо (создание брони,
 * приглашение сотрудника и т. п.). Это ключевое свойство transactional
 * outbox (design.md §Property 10, Req 19.6): письмо ставится в очередь
 * тогда и только тогда, когда бизнес-операция закоммитилась. При откате
 * транзакции запись outbox откатывается вместе с ней — «фантомных» писем
 * без брони не бывает, и наоборот.
 *
 * Само письмо НЕ отправляется здесь. Запись создаётся в статусе `PENDING`;
 * worker `email-send` (task 10.2, `apps/workers`) сканирует PENDING,
 * рендерит шаблон (task 10.4) и отправляет через провайдера (task 10.3) с
 * retry-политикой (Req 19.4, 19.5).
 *
 * Почему в `@hotel-pms/db`. Helper привязан к `Prisma.TransactionClient`,
 * поэтому его естественное место — пакет БД, а не `shared` (там нет
 * зависимости на Prisma). И `apps/web` (Server Actions), и `apps/workers`
 * (фоновые джобы, которые тоже могут ставить письма) импортируют его
 * отсюда.
 *
 * RLS. `EmailOutbox` — tenant-scoped таблица (RLS активна). Поэтому `tx`
 * ОБЯЗАН быть транзакцией с установленным tenant-контекстом —
 * то есть полученной через `withTenant(tenantId, async (tx) => …)`.
 * Вставка с чужим `tenantId` будет отклонена политикой RLS (SQLSTATE
 * 42501). Для системных писем без tenant-scope (их в v1 нет) потребовался
 * бы отдельный путь.
 */

import type { Prisma } from "@prisma/client";

/** Тип письма (соответствует enum `EmailType` в schema.prisma). */
export type EnqueueEmailType = "BOOKING_CONFIRMATION" | "STAFF_INVITATION";

/** Язык письма (соответствует enum `Locale`). */
export type EnqueueEmailLanguage = "ru" | "kk" | "en";

/**
 * Вход `enqueueEmail`. `payload` — произвольный JSON с данными для
 * шаблона (ссылки, даты, суммы); конкретную форму валидирует рендер
 * шаблона (task 10.4), а не этот helper.
 */
export interface EnqueueEmailInput {
  readonly tenantId: string;
  readonly type: EnqueueEmailType;
  readonly recipientEmail: string;
  readonly language: EnqueueEmailLanguage;
  /** reservationId / invitationId и т.п. (опционально). */
  readonly relatedEntityId?: string | null;
  /** Данные для шаблона письма. */
  readonly payload: Prisma.InputJsonValue;
  /** Тестовый режим: письмо не уходит реальному получателю (Req 19.29). */
  readonly testMode?: boolean;
}

/**
 * Минимальный интерфейс транзакционного клиента, который нужен helper'у.
 * Сужаем до `emailOutbox.create`, чтобы тип принимал как полный
 * `Prisma.TransactionClient`, так и `TenantPrismaTransaction` из
 * `tenant-context` (который является `Omit<TransactionClient, …>`).
 */
type EmailOutboxCreateClient = {
  emailOutbox: {
    create: (args: {
      data: Prisma.EmailOutboxUncheckedCreateInput;
      select: { id: true };
    }) => Promise<{ id: string }>;
  };
};

/**
 * Ставит письмо в outbox в рамках переданной транзакции и возвращает id
 * созданной записи. Должен вызываться внутри `withTenant(...)` —
 * `EmailOutbox` подчинён RLS (см. шапку файла).
 *
 * Пример:
 *
 *   await withTenant(tenant.id, async (tx) => {
 *     const invitation = await tx.invitation.create({ … });
 *     await enqueueEmail(tx, {
 *       tenantId: tenant.id,
 *       type: "STAFF_INVITATION",
 *       recipientEmail: invitation.email,
 *       language: tenant.defaultLocale,
 *       relatedEntityId: invitation.id,
 *       payload: { invitePath: `/…/invite/${rawToken}` },
 *     });
 *   });
 */
export async function enqueueEmail(
  tx: EmailOutboxCreateClient,
  input: EnqueueEmailInput,
): Promise<string> {
  const row = await tx.emailOutbox.create({
    data: {
      tenantId: input.tenantId,
      type: input.type,
      recipientEmail: input.recipientEmail,
      language: input.language,
      relatedEntityId: input.relatedEntityId ?? null,
      payload: input.payload,
      status: "PENDING",
      testMode: input.testMode ?? false,
    },
    select: { id: true },
  });
  return row.id;
}
