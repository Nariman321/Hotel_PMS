import "server-only";

import { type Prisma } from "@hotel-pms/db";

import {
  SETUP_FLAG_COLUMN,
  SETUP_PROGRESS_EVENT,
} from "./setup-progress-flags";
import type { OnboardingStepKey } from "./steps";

export {
  SETUP_FLAG_COLUMN,
  SETUP_PROGRESS_EVENT,
  type SetupFlagColumn,
} from "./setup-progress-flags";

/**
 * Hotel PMS — запись Setup_Progress + аудит (task 9.2, фундамент task 9.8,
 * Req 18.14, 18.18).
 *
 * `setSetupFlag` в ОДНОЙ транзакции выставляет булев флаг шага на `Tenant`
 * и пишет `AuditLog` с типом события изменения Setup_Progress (Req 18.18:
 * тенант, пользователь, имя флага, новое значение). `Tenant` и `AuditLog`
 * — глобальные таблицы (RLS на них не действует, см. design.md §4.4),
 * поэтому пишем через переданный транзакционный клиент глобального
 * `prisma`; cross-tenant закрыт на уровне Server Action через
 * `requireRole()` (tenant из URL) + явный `where: { id: tenantId }`.
 *
 * Маппинг шаг → колонка и имя события вынесены в чистый
 * `setup-progress-flags.ts` (без `server-only`), чтобы их можно было
 * юнит-тестировать.
 */

/**
 * Выставляет флаг Setup_Progress шага `step` в `value` и фиксирует
 * изменение в `AuditLog` — обе операции в переданном транзакционном
 * клиенте `tx` (Req 18.18 «в той же транзакции»).
 *
 * Вызывается из Server Action шага внутри `prisma.$transaction(...)`,
 * чтобы установка флага и доменная запись шага (профиль, room type,
 * номера и т. п.) были атомарны: при откате бизнес-операции флаг и
 * аудиторская запись тоже откатываются (Req 18.14, 18.18).
 *
 * Идемпотентно по значению: всегда пишет `value`, повторный вызов с тем
 * же значением безопасен. Аудиторская запись создаётся при каждом вызове
 * (даже если значение не изменилось) — это сознательный аудиторский след
 * действия пользователя «завершить шаг».
 */
export async function setSetupFlag(
  tx: Prisma.TransactionClient,
  params: {
    readonly tenantId: string;
    readonly userId: string;
    readonly step: OnboardingStepKey;
    readonly value: boolean;
  },
): Promise<void> {
  const { tenantId, userId, step, value } = params;
  const column = SETUP_FLAG_COLUMN[step];

  await tx.tenant.update({
    where: { id: tenantId },
    data: { [column]: value },
  });

  await tx.auditLog.create({
    data: {
      tenantId,
      userId,
      eventType: SETUP_PROGRESS_EVENT,
      entityType: "Tenant",
      entityId: tenantId,
      outcome: "SUCCESS",
      payload: { step, flag: column, value },
    },
  });
}
