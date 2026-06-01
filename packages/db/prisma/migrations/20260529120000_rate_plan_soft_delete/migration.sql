-- Add soft-delete column to RatePlan (Req 23, design.md §5).
-- Pricing_Service (task 6.1) uses `deletedAt IS NULL` to filter out
-- removed plans without breaking foreign-key references from past
-- Charges (Charge stores the price, not a Rate_Plan id).

ALTER TABLE "RatePlan"
  ADD COLUMN "deletedAt" TIMESTAMP(3);
