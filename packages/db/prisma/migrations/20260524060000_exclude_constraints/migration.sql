-- EXCLUDE constraint: prevent overlapping reservations on the same room
-- for active statuses (BOOKED, CHECKED_IN, PROVISIONAL).
-- Uses daterange with '[)' semantics matching Req 5.3 (checkIn inclusive, checkOut exclusive).
-- btree_gist extension already enabled in 20260524054254_init.
--
-- The constraint includes tenantId for completeness (multi-tenant isolation),
-- though RLS provides the primary tenant boundary.

ALTER TABLE "Reservation"
ADD CONSTRAINT "reservation_no_overlap"
EXCLUDE USING gist (
  "tenantId" WITH =,
  "roomId" WITH =,
  daterange("checkInDate", "checkOutDate", '[)') WITH &&
)
WHERE ("status" IN ('BOOKED'::"ReservationStatus", 'CHECKED_IN'::"ReservationStatus", 'PROVISIONAL'::"ReservationStatus"));
