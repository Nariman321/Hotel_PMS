-- Append-only AuditLog: prevent any UPDATE or DELETE (Req 13.7).
-- Records can only be INSERTed. This is the database-level enforcement
-- of the immutability requirement.

CREATE OR REPLACE FUNCTION audit_log_immutable()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only: UPDATE and DELETE are forbidden (Req 13.7).'
    USING ERRCODE = 'restrict_violation';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW
EXECUTE FUNCTION audit_log_immutable();
