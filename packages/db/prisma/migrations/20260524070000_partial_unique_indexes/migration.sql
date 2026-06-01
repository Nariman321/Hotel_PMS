-- Partial unique indexes for soft-delete and conditional uniqueness.
-- Prisma cannot generate these natively — they require WHERE clauses.

-- Room number unique per tenant among active (non-deleted) rooms (Req 3.7).
CREATE UNIQUE INDEX "Room_tenantId_number_active_key"
ON "Room" ("tenantId", "number")
WHERE "deletedAt" IS NULL;

-- RoomType code unique per tenant among active (non-deleted) room types (Req 3.3).
CREATE UNIQUE INDEX "RoomType_tenantId_code_active_key"
ON "RoomType" ("tenantId", "code")
WHERE "deletedAt" IS NULL;

-- Only one PENDING invitation per email per tenant (Req 19.14).
CREATE UNIQUE INDEX "Invitation_tenantId_email_pending_key"
ON "Invitation" ("tenantId", "email")
WHERE "status" = 'PENDING'::"InvitationStatus";
