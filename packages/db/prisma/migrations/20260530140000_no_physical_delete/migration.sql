-- Hotel PMS — запрет физического DELETE для финансовых/исторических
-- таблиц (task 15.6, Req 23.6).
--
-- Reservation, Folio, Charge, Payment, ReservationChangeLog не должны
-- удаляться физически: вместо удаления применяется отмена/сторно/soft-
-- delete, чтобы сохранить целостность бухгалтерии и журнала аудита
-- (Req 23.6, 21.8). AuditLog уже защищён триггером `audit_log_immutable`
-- (миграция 0003) — здесь добавляем общий guard для остальных.
--
-- Реализация: BEFORE DELETE trigger, бросающий исключение. На уровне
-- приложения мы и так не вызываем delete по этим сущностям, но триггер —
-- defense-in-depth даже против прямого SQL.

CREATE OR REPLACE FUNCTION forbid_physical_delete()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Physical DELETE is forbidden on % (Req 23.6): use cancel/reverse/soft-delete instead', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Reservation_no_delete"
  BEFORE DELETE ON "Reservation"
  FOR EACH ROW EXECUTE FUNCTION forbid_physical_delete();

CREATE TRIGGER "Folio_no_delete"
  BEFORE DELETE ON "Folio"
  FOR EACH ROW EXECUTE FUNCTION forbid_physical_delete();

CREATE TRIGGER "Charge_no_delete"
  BEFORE DELETE ON "Charge"
  FOR EACH ROW EXECUTE FUNCTION forbid_physical_delete();

CREATE TRIGGER "Payment_no_delete"
  BEFORE DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION forbid_physical_delete();

CREATE TRIGGER "ReservationChangeLog_no_delete"
  BEFORE DELETE ON "ReservationChangeLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_physical_delete();
