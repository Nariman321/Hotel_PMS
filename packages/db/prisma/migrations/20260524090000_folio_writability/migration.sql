-- Folio writability trigger: prevent INSERT of Charge or Payment
-- when the parent Folio is in state CLOSED or CLOSED_FINAL (Req 6.7, 6.8, 9.17).
-- REOPENED state allows writes (Req 6.10).

CREATE OR REPLACE FUNCTION folio_assert_writable()
RETURNS TRIGGER AS $$
DECLARE
  folio_state "FolioState";
BEGIN
  SELECT state INTO folio_state
  FROM "Folio"
  WHERE id = NEW."folioId";

  IF folio_state IN ('CLOSED', 'CLOSED_FINAL') THEN
    RAISE EXCEPTION 'Cannot add % to Folio in state %: Folio is closed (Req 6.7, 9.17).',
      TG_TABLE_NAME, folio_state
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_charge_folio_writable
BEFORE INSERT ON "Charge"
FOR EACH ROW
EXECUTE FUNCTION folio_assert_writable();

CREATE TRIGGER trg_payment_folio_writable
BEFORE INSERT ON "Payment"
FOR EACH ROW
EXECUTE FUNCTION folio_assert_writable();
