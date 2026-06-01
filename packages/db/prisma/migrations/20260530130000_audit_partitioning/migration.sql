-- Hotel PMS — AuditLog monthly partitioning (task 1.8, Req 13.6).
--
-- Превращает AuditLog в RANGE-партиционированную по месяцам таблицу и
-- добавляет функцию `create_audit_partition(month)` + 12 партиций вперёд.
--
-- ВАЖНО: партиционирование требует, чтобы ключ партиции (`occurredAt`)
-- входил в PRIMARY KEY. Поэтому PK меняется с (`id`) на (`id`,
-- `occurredAt`). Конвертация выполняется через rename + копирование, что
-- безопасно только при контролируемом деплое (НЕ применять на shared-БД
-- без согласования — см. AGENTS.md §7). На свежей БД отрабатывает с нуля.
--
-- Стратегия (idempotent-friendly):
--   1. Переименовать существующую AuditLog → AuditLog_legacy.
--   2. Создать партиционированную AuditLog (PARTITION BY RANGE occurredAt).
--   3. Функция create_audit_partition(date) создаёт месячную партицию.
--   4. Создать партиции: текущий месяц − 1 .. + 12.
--   5. Перелить данные из legacy в партиционированную, затем удалить legacy.
--   6. Пересоздать индексы и immutability-триггер на новой таблице.

-- 1. Сохраняем старую таблицу.
ALTER TABLE "AuditLog" RENAME TO "AuditLog_legacy";

-- 2. Новая партиционированная таблица (структура идентична init).
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "tenantId" UUID,
    "userId" VARCHAR(36),
    "eventType" VARCHAR(80) NOT NULL,
    "entityType" VARCHAR(40),
    "entityId" UUID,
    "ip" INET,
    "outcome" "AuditOutcome" NOT NULL,
    "payload" JSONB NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id", "occurredAt")
) PARTITION BY RANGE ("occurredAt");

-- 3. Функция создания месячной партиции (idempotent).
CREATE OR REPLACE FUNCTION create_audit_partition(p_month DATE)
RETURNS void AS $$
DECLARE
  v_start DATE := date_trunc('month', p_month)::date;
  v_end   DATE := (date_trunc('month', p_month) + INTERVAL '1 month')::date;
  v_name  TEXT := 'AuditLog_' || to_char(v_start, 'YYYY_MM');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE relname = v_name
  ) THEN
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF "AuditLog" FOR VALUES FROM (%L) TO (%L)',
      v_name, v_start, v_end
    );
  END IF;
END;
$$ LANGUAGE plpgsql;

-- 4. Партиции: прошлый месяц .. +12 месяцев вперёд.
DO $$
DECLARE
  i INT;
BEGIN
  FOR i IN -1..12 LOOP
    PERFORM create_audit_partition((date_trunc('month', now()) + (i || ' month')::interval)::date);
  END LOOP;
END;
$$;

-- 5. Переливаем исторические данные и убираем legacy.
INSERT INTO "AuditLog" (
  "id", "tenantId", "userId", "eventType", "entityType",
  "entityId", "ip", "outcome", "payload", "occurredAt"
)
SELECT
  "id", "tenantId", "userId", "eventType", "entityType",
  "entityId", "ip", "outcome", "payload", "occurredAt"
FROM "AuditLog_legacy";

-- Синхронизируем sequence id, чтобы новые вставки не конфликтовали.
SELECT setval(
  pg_get_serial_sequence('"AuditLog"', 'id'),
  COALESCE((SELECT MAX("id") FROM "AuditLog"), 1)
);

DROP TABLE "AuditLog_legacy";

-- 6. Индексы (Req 13.5) на партиционированной таблице.
CREATE INDEX "AuditLog_tenantId_occurredAt_idx"
  ON "AuditLog" ("tenantId", "occurredAt" DESC);
CREATE INDEX "AuditLog_tenantId_userId_occurredAt_idx"
  ON "AuditLog" ("tenantId", "userId", "occurredAt" DESC);
CREATE INDEX "AuditLog_tenantId_eventType_occurredAt_idx"
  ON "AuditLog" ("tenantId", "eventType", "occurredAt" DESC);
CREATE INDEX "AuditLog_tenantId_entityType_entityId_occurredAt_idx"
  ON "AuditLog" ("tenantId", "entityType", "entityId", "occurredAt" DESC);

-- Immutability-триггер (Req 13.7): запрет UPDATE/DELETE. Функция
-- `audit_log_immutable()` создана миграцией 0003_audit_immutable.
CREATE TRIGGER "audit_log_immutable_trg"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
