-- Hotel PMS — perf indexes (task 1.9, design §18.3, Req 22.2–22.6).
--
-- ПРИМЕЧАНИЕ. Все индексы из design §18.3 уже были созданы Prisma из
-- `@@index(...)` в `schema.prisma` ещё в `0001_init`. Эта миграция —
-- идемпотентная страховка: `CREATE INDEX IF NOT EXISTS` гарантирует
-- наличие критичных для p95 индексов даже если схема будет изменена в
-- будущем или индекс случайно удалят. На существующей БД она ничего не
-- меняет (все индексы уже есть), но фиксирует контракт производительности
-- явным DDL, который читается без обращения к Prisma-схеме.
--
-- НЕ применяется автоматически к shared-окружениям: применяется обычным
-- `prisma migrate deploy` в рамках релиза.

-- Reservation: Booking_Grid range query + EXCLUDE support (Req 22.2).
CREATE INDEX IF NOT EXISTS "Reservation_tenantId_roomId_checkInDate_checkOutDate_idx"
  ON "Reservation" ("tenantId", "roomId", "checkInDate", "checkOutDate");
CREATE INDEX IF NOT EXISTS "Reservation_tenantId_status_idx"
  ON "Reservation" ("tenantId", "status");
CREATE INDEX IF NOT EXISTS "Reservation_tenantId_status_provisionalUntil_idx"
  ON "Reservation" ("tenantId", "status", "provisionalUntil");

-- RatePlan: Pricing_Service lookup (Req 22.4, 22.5).
CREATE INDEX IF NOT EXISTS "RatePlan_tenantId_roomTypeId_validFrom_validTo_idx"
  ON "RatePlan" ("tenantId", "roomTypeId", "validFrom", "validTo");

-- Guest: search by name / phone / email (Req 7.2).
CREATE INDEX IF NOT EXISTS "Guest_tenantId_lastName_firstName_idx"
  ON "Guest" ("tenantId", "lastName", "firstName");
CREATE INDEX IF NOT EXISTS "Guest_tenantId_phone_idx"
  ON "Guest" ("tenantId", "phone");
CREATE INDEX IF NOT EXISTS "Guest_tenantId_email_idx"
  ON "Guest" ("tenantId", "email");

-- AuditLog: журнал аудита (Req 13.5).
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_occurredAt_idx"
  ON "AuditLog" ("tenantId", "occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_eventType_occurredAt_idx"
  ON "AuditLog" ("tenantId", "eventType", "occurredAt" DESC);
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_userId_occurredAt_idx"
  ON "AuditLog" ("tenantId", "userId", "occurredAt" DESC);

-- Charge: folio rendering + reports (Req 22.6, 15.x).
CREATE INDEX IF NOT EXISTS "Charge_tenantId_folioId_occurredAt_idx"
  ON "Charge" ("tenantId", "folioId", "occurredAt");
CREATE INDEX IF NOT EXISTS "Charge_tenantId_occurredAt_category_idx"
  ON "Charge" ("tenantId", "occurredAt", "category");

-- Payment: Shift_Report (Req 15.10).
CREATE INDEX IF NOT EXISTS "Payment_tenantId_registeredBy_registeredAt_idx"
  ON "Payment" ("tenantId", "registeredBy", "registeredAt");

-- EmailOutbox: worker dispatch (Req 19.4).
CREATE INDEX IF NOT EXISTS "EmailOutbox_tenantId_status_createdAt_idx"
  ON "EmailOutbox" ("tenantId", "status", "createdAt");

-- LoginAttempt: lockout check (Req 2.13).
CREATE INDEX IF NOT EXISTS "LoginAttempt_email_attemptedAt_idx"
  ON "LoginAttempt" ("email", "attemptedAt" DESC);

-- RateLimitBucket: rate limit lookup (Req 17.23).
CREATE INDEX IF NOT EXISTS "RateLimitBucket_scope_key_windowStart_idx"
  ON "RateLimitBucket" ("scope", "key", "windowStart" DESC);
