-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'HOTEL_OWNER', 'RECEPTIONIST', 'HOUSEKEEPER');

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('ru', 'kk', 'en');

-- CreateEnum
CREATE TYPE "Theme" AS ENUM ('light', 'dark', 'system');

-- CreateEnum
CREATE TYPE "BedType" AS ENUM ('SINGLE', 'DOUBLE', 'TWIN', 'KING', 'QUEEN', 'BUNK', 'SOFA');

-- CreateEnum
CREATE TYPE "HousekeepingStatus" AS ENUM ('CLEAN', 'DIRTY', 'INSPECTED', 'OUT_OF_ORDER');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('PROVISIONAL', 'BOOKED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('FRONT_DESK', 'WALK_IN', 'BOOKING_ENGINE');

-- CreateEnum
CREATE TYPE "ReservationChangeType" AS ENUM ('CREATE', 'UPDATE_DATES', 'UPDATE_ROOM', 'UPDATE_GUEST', 'UPDATE_NOTES', 'CANCEL', 'CHECK_IN', 'CHECK_OUT', 'MARK_NO_SHOW', 'CONFIRM', 'EXPIRE', 'REOPEN_FOLIO', 'ADD_CHARGE', 'REVERSE_CHARGE', 'REVERSE_PAYMENT');

-- CreateEnum
CREATE TYPE "FolioState" AS ENUM ('OPEN', 'CLOSED', 'REOPENED', 'CLOSED_FINAL');

-- CreateEnum
CREATE TYPE "ChargeCategory" AS ENUM ('LODGING', 'FOOD_BEVERAGE', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'KASPI');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'FAILURE');

-- CreateEnum
CREATE TYPE "EmailType" AS ENUM ('BOOKING_CONFIRMATION', 'STAFF_INVITATION');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('CREATED', 'VERIFIED', 'FAILED');

-- CreateTable
CREATE TABLE "Tenant" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "contactEmail" VARCHAR(254) NOT NULL,
    "contactPhone" VARCHAR(20),
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Almaty',
    "defaultLocale" "Locale" NOT NULL DEFAULT 'ru',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'KZT',
    "bookingEngineEnabled" BOOLEAN NOT NULL DEFAULT false,
    "setupHotelProfile" BOOLEAN NOT NULL DEFAULT false,
    "setupRoomTypes" BOOLEAN NOT NULL DEFAULT false,
    "setupRooms" BOOLEAN NOT NULL DEFAULT false,
    "setupBaseRatePlan" BOOLEAN NOT NULL DEFAULT false,
    "setupStaffUsers" BOOLEAN NOT NULL DEFAULT false,
    "subscriptionPlanId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "userLimit" INTEGER NOT NULL,
    "roomLimit" INTEGER NOT NULL,
    "monthlyPriceKzt" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" VARCHAR(72) NOT NULL,
    "role" "Role" NOT NULL,
    "fullName" VARCHAR(200) NOT NULL,
    "preferredLocale" "Locale" NOT NULL DEFAULT 'ru',
    "preferredTheme" "Theme" NOT NULL DEFAULT 'system',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomType" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "baseCapacity" INTEGER NOT NULL,
    "bedType" "BedType" NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomTypeTranslation" (
    "id" UUID NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "locale" "Locale" NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),

    CONSTRAINT "RoomTypeTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "number" VARCHAR(10) NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "floor" INTEGER NOT NULL,
    "housekeepingStatus" "HousekeepingStatus" NOT NULL DEFAULT 'CLEAN',
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HousekeepingStatusHistory" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "fromStatus" "HousekeepingStatus" NOT NULL,
    "toStatus" "HousekeepingStatus" NOT NULL,
    "changedBy" UUID NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HousekeepingStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatePlan" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,
    "pricePerNight" DECIMAL(15,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RatePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Guest" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "middleName" VARCHAR(100),
    "dateOfBirth" DATE,
    "documentType" VARCHAR(32),
    "documentNumber" VARCHAR(32),
    "citizenship" VARCHAR(80),
    "phone" VARCHAR(20),
    "email" VARCHAR(254),
    "isAnonymized" BOOLEAN NOT NULL DEFAULT false,
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "checkInDate" DATE NOT NULL,
    "checkOutDate" DATE NOT NULL,
    "guestsCount" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL,
    "bookingSource" "BookingSource" NOT NULL,
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "needsManualPricing" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(1000),
    "provisionalUntil" TIMESTAMP(3),
    "confirmationTokenHash" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "checkedInAt" TIMESTAMP(3),
    "checkedOutAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" UUID,
    "noShowAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservationChangeLog" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "reservationId" UUID NOT NULL,
    "userId" UUID,
    "changeType" "ReservationChangeType" NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReservationChangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Folio" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "reservationId" UUID NOT NULL,
    "state" "FolioState" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedBy" UUID,
    "reopenedAt" TIMESTAMP(3),
    "reopenedBy" UUID,
    "reopenReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Folio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Charge" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "folioId" UUID NOT NULL,
    "category" "ChargeCategory" NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "note" VARCHAR(500),
    "createdBy" UUID,
    "reversedById" UUID,
    "reverseReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "folioId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registeredBy" UUID NOT NULL,
    "kaspiReference" VARCHAR(64),
    "reversedById" UUID,
    "reverseReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailOutbox" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "type" "EmailType" NOT NULL,
    "recipientEmail" VARCHAR(254) NOT NULL,
    "language" "Locale" NOT NULL,
    "relatedEntityId" UUID,
    "payload" JSONB NOT NULL,
    "status" "EmailStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMP(3),
    "lastError" VARCHAR(1000),
    "testMode" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "language" "Locale" NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "createdBy" UUID NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackupSnapshotMeta" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "sizeBytes" BIGINT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "location" VARCHAR(500) NOT NULL,
    "encryptedAtRest" BOOLEAN NOT NULL DEFAULT true,
    "status" "BackupStatus" NOT NULL,
    "notes" VARCHAR(1000),

    CONSTRAINT "BackupSnapshotMeta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "id" BIGSERIAL NOT NULL,
    "scope" VARCHAR(40) NOT NULL,
    "key" VARCHAR(200) NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAttempt" (
    "id" BIGSERIAL NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "success" BOOLEAN NOT NULL,
    "ip" INET,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" UUID NOT NULL,
    "tenantId" UUID,
    "scope" VARCHAR(120) NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" CHAR(64) NOT NULL,
    "responseJson" JSONB NOT NULL,
    "statusCode" INTEGER NOT NULL DEFAULT 200,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- CreateIndex
CREATE INDEX "Tenant_slug_idx" ON "Tenant"("slug");

-- CreateIndex
CREATE INDEX "Tenant_subscriptionPlanId_idx" ON "Tenant"("subscriptionPlanId");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_tenantId_key" ON "User"("email", "tenantId");

-- CreateIndex
CREATE INDEX "RoomType_tenantId_idx" ON "RoomType"("tenantId");

-- CreateIndex
CREATE INDEX "RoomType_tenantId_deletedAt_idx" ON "RoomType"("tenantId", "deletedAt");

-- CreateIndex
CREATE INDEX "RoomTypeTranslation_roomTypeId_idx" ON "RoomTypeTranslation"("roomTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "RoomTypeTranslation_roomTypeId_locale_key" ON "RoomTypeTranslation"("roomTypeId", "locale");

-- CreateIndex
CREATE INDEX "Room_tenantId_idx" ON "Room"("tenantId");

-- CreateIndex
CREATE INDEX "Room_tenantId_deletedAt_idx" ON "Room"("tenantId", "deletedAt");

-- CreateIndex
CREATE INDEX "Room_tenantId_roomTypeId_idx" ON "Room"("tenantId", "roomTypeId");

-- CreateIndex
CREATE INDEX "HousekeepingStatusHistory_tenantId_roomId_changedAt_idx" ON "HousekeepingStatusHistory"("tenantId", "roomId", "changedAt");

-- CreateIndex
CREATE INDEX "HousekeepingStatusHistory_tenantId_changedAt_idx" ON "HousekeepingStatusHistory"("tenantId", "changedAt");

-- CreateIndex
CREATE INDEX "RatePlan_tenantId_roomTypeId_validFrom_validTo_idx" ON "RatePlan"("tenantId", "roomTypeId", "validFrom", "validTo");

-- CreateIndex
CREATE INDEX "Guest_tenantId_idx" ON "Guest"("tenantId");

-- CreateIndex
CREATE INDEX "Guest_tenantId_lastName_firstName_idx" ON "Guest"("tenantId", "lastName", "firstName");

-- CreateIndex
CREATE INDEX "Guest_tenantId_phone_idx" ON "Guest"("tenantId", "phone");

-- CreateIndex
CREATE INDEX "Guest_tenantId_email_idx" ON "Guest"("tenantId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_confirmationTokenHash_key" ON "Reservation"("confirmationTokenHash");

-- CreateIndex
CREATE INDEX "Reservation_tenantId_status_idx" ON "Reservation"("tenantId", "status");

-- CreateIndex
CREATE INDEX "Reservation_tenantId_roomId_checkInDate_checkOutDate_idx" ON "Reservation"("tenantId", "roomId", "checkInDate", "checkOutDate");

-- CreateIndex
CREATE INDEX "Reservation_tenantId_status_provisionalUntil_idx" ON "Reservation"("tenantId", "status", "provisionalUntil");

-- CreateIndex
CREATE INDEX "Reservation_tenantId_guestId_idx" ON "Reservation"("tenantId", "guestId");

-- CreateIndex
CREATE INDEX "Reservation_tenantId_checkInDate_idx" ON "Reservation"("tenantId", "checkInDate");

-- CreateIndex
CREATE INDEX "Reservation_tenantId_checkOutDate_idx" ON "Reservation"("tenantId", "checkOutDate");

-- CreateIndex
CREATE INDEX "ReservationChangeLog_tenantId_reservationId_createdAt_idx" ON "ReservationChangeLog"("tenantId", "reservationId", "createdAt");

-- CreateIndex
CREATE INDEX "ReservationChangeLog_tenantId_createdAt_idx" ON "ReservationChangeLog"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Folio_reservationId_key" ON "Folio"("reservationId");

-- CreateIndex
CREATE INDEX "Folio_tenantId_idx" ON "Folio"("tenantId");

-- CreateIndex
CREATE INDEX "Folio_tenantId_state_idx" ON "Folio"("tenantId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Charge_reversedById_key" ON "Charge"("reversedById");

-- CreateIndex
CREATE INDEX "Charge_tenantId_folioId_occurredAt_idx" ON "Charge"("tenantId", "folioId", "occurredAt");

-- CreateIndex
CREATE INDEX "Charge_tenantId_occurredAt_category_idx" ON "Charge"("tenantId", "occurredAt", "category");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_reversedById_key" ON "Payment"("reversedById");

-- CreateIndex
CREATE INDEX "Payment_tenantId_folioId_idx" ON "Payment"("tenantId", "folioId");

-- CreateIndex
CREATE INDEX "Payment_tenantId_paidAt_method_idx" ON "Payment"("tenantId", "paidAt", "method");

-- CreateIndex
CREATE INDEX "Payment_tenantId_registeredAt_method_idx" ON "Payment"("tenantId", "registeredAt", "method");

-- CreateIndex
CREATE INDEX "Payment_tenantId_registeredBy_registeredAt_idx" ON "Payment"("tenantId", "registeredBy", "registeredAt");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_occurredAt_idx" ON "AuditLog"("tenantId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_userId_occurredAt_idx" ON "AuditLog"("tenantId", "userId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_eventType_occurredAt_idx" ON "AuditLog"("tenantId", "eventType", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_entityType_entityId_occurredAt_idx" ON "AuditLog"("tenantId", "entityType", "entityId", "occurredAt" DESC);

-- CreateIndex
CREATE INDEX "EmailOutbox_tenantId_status_createdAt_idx" ON "EmailOutbox"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "EmailOutbox_tenantId_relatedEntityId_idx" ON "EmailOutbox"("tenantId", "relatedEntityId");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");

-- CreateIndex
CREATE INDEX "Invitation_tenantId_email_status_idx" ON "Invitation"("tenantId", "email", "status");

-- CreateIndex
CREATE INDEX "Invitation_tenantId_status_idx" ON "Invitation"("tenantId", "status");

-- CreateIndex
CREATE INDEX "Invitation_expiresAt_idx" ON "Invitation"("expiresAt");

-- CreateIndex
CREATE INDEX "BackupSnapshotMeta_createdAt_idx" ON "BackupSnapshotMeta"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "BackupSnapshotMeta_status_createdAt_idx" ON "BackupSnapshotMeta"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "RateLimitBucket_scope_key_windowStart_idx" ON "RateLimitBucket"("scope", "key", "windowStart" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "RateLimitBucket_scope_key_windowStart_key" ON "RateLimitBucket"("scope", "key", "windowStart");

-- CreateIndex
CREATE INDEX "LoginAttempt_email_attemptedAt_idx" ON "LoginAttempt"("email", "attemptedAt" DESC);

-- CreateIndex
CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyKey_key_key" ON "IdempotencyKey"("key");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyKey_tenantId_scope_key_key" ON "IdempotencyKey"("tenantId", "scope", "key");

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_subscriptionPlanId_fkey" FOREIGN KEY ("subscriptionPlanId") REFERENCES "SubscriptionPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomType" ADD CONSTRAINT "RoomType_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomTypeTranslation" ADD CONSTRAINT "RoomTypeTranslation_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HousekeepingStatusHistory" ADD CONSTRAINT "HousekeepingStatusHistory_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationChangeLog" ADD CONSTRAINT "ReservationChangeLog_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "Charge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reversedById_fkey" FOREIGN KEY ("reversedById") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
