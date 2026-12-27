BEGIN;

ALTER TABLE "Offer" ADD COLUMN "acceptedAt" TIMESTAMP(3),
                    ADD COLUMN "closedAt" TIMESTAMP(3);
-- Preserve existing history without fabricating acceptances for cancelled reservations.
UPDATE "Offer" f SET "acceptedAt" = COALESCE(
  (SELECT min(at) FROM "Event" e WHERE e."orderId"=f."orderId" AND kind='ASSIGNED'), f.created)
FROM "Order" o WHERE o.id=f."orderId" AND o.rider=f.rider
  AND f.phase IN ('ASSIGNED','CLOSED');
UPDATE "Offer" f SET "closedAt" = CASE WHEN f.phase='EXPIRED' THEN f.expires ELSE o.changed END
FROM "Order" o WHERE o.id=f."orderId" AND f.phase IN ('CLOSED','EXPIRED');

-- A rider may receive a later offer after expiry. An accepted order can never be reassigned.
CREATE UNIQUE INDEX IF NOT EXISTS one_live_offer ON "Offer"("orderId") WHERE phase IN ('PENDING','ASSIGNED');
CREATE UNIQUE INDEX IF NOT EXISTS one_live_slot ON "Offer"(rider,slot) WHERE phase IN ('PENDING','ASSIGNED');
CREATE UNIQUE INDEX one_accepted_offer_ever ON "Offer" ("orderId") WHERE "acceptedAt" IS NOT NULL;
CREATE UNIQUE INDEX one_assignment_event ON "Event" ("orderId") WHERE kind='ASSIGNED';
ALTER TABLE "Offer" ADD CONSTRAINT valid_slot CHECK (slot >= 1);
CREATE INDEX offer_activity ON "Offer" (created DESC);

DO $$
BEGIN
  IF EXISTS (SELECT FROM "Offer" f JOIN "Actor" a ON a.id=f.rider
      WHERE f.phase IN ('PENDING','ASSIGNED') AND (a.role <> 'RIDER' OR f.slot>a.capacity))
    OR EXISTS (SELECT FROM "Order" o LEFT JOIN "Offer" f ON f."orderId"=o.id AND f.phase='ASSIGNED'
      WHERE (CASE WHEN o.status IN ('READY','PICKED_UP') THEN o.rider END) IS DISTINCT FROM f.rider)
  THEN RAISE EXCEPTION 'Resolve inconsistent live deliveries before migration'; END IF;
END;
$$;

-- Existing one_live_slot and one_live_offer unique indexes arbitrate concurrent inserts.
CREATE FUNCTION guard_offer() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE limit_slots integer;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.phase <> 'PENDING' OR NEW."acceptedAt" IS NOT NULL OR NEW."closedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'New offers must be pending';
    END IF;
    PERFORM 1 FROM "Order" WHERE id=NEW."orderId" AND status='READY' AND rider IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order not dispatchable'; END IF;
    SELECT capacity INTO limit_slots FROM "Actor" WHERE id=NEW.rider AND role='RIDER' FOR UPDATE;
    IF limit_slots IS NULL OR NEW.slot>limit_slots THEN RAISE EXCEPTION 'Invalid rider capacity slot'; END IF;
    NEW.created := clock_timestamp() AT TIME ZONE 'UTC';
    NEW.expires := NEW.created + interval '30 seconds';
    RETURN NEW;
  END IF;
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Offer history is append only'; END IF;
  IF (NEW.id,NEW."orderId",NEW.rider,NEW.slot,NEW.created,NEW.expires,NEW."acceptedAt",NEW."closedAt")
      IS DISTINCT FROM (OLD.id,OLD."orderId",OLD.rider,OLD.slot,OLD.created,OLD.expires,OLD."acceptedAt",OLD."closedAt")
    THEN RAISE EXCEPTION 'Immutable offer identity or time'; END IF;
  IF OLD.phase='PENDING' AND NEW.phase='ASSIGNED' THEN
    NEW."acceptedAt" := clock_timestamp() AT TIME ZONE 'UTC';
    IF NEW."acceptedAt">=OLD.expires THEN RETURN NULL; END IF;
  ELSIF (OLD.phase IN ('PENDING','ASSIGNED') AND NEW.phase='CLOSED')
      OR (OLD.phase='PENDING' AND NEW.phase='EXPIRED' AND OLD.expires<=clock_timestamp() AT TIME ZONE 'UTC') THEN
    NEW."closedAt" := clock_timestamp() AT TIME ZONE 'UTC';
  ELSE RAISE EXCEPTION 'Invalid offer transition'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enforce_offer BEFORE INSERT OR UPDATE OR DELETE ON "Offer"
FOR EACH ROW EXECUTE FUNCTION guard_offer();

CREATE FUNCTION guard_rider_limits() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (SELECT FROM "Offer" WHERE rider=OLD.id AND phase IN ('PENDING','ASSIGNED')
             AND (slot>NEW.capacity OR NEW.role<>'RIDER'))
    THEN RAISE EXCEPTION 'Active slots would exceed rider capacity'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enforce_capacity BEFORE UPDATE OF role,capacity ON "Actor"
FOR EACH ROW EXECUTE FUNCTION guard_rider_limits();

-- Both writes must agree at commit regardless of their order within a transaction.
CREATE FUNCTION verify_delivery() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE oid text; delivery "Order"%ROWTYPE; reservation "Offer"%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME='Order' THEN
    oid:=NEW.id;
    IF TG_OP='UPDATE' AND OLD.rider IS NOT NULL AND NEW.rider IS DISTINCT FROM OLD.rider
      THEN RAISE EXCEPTION 'Assigned rider is immutable'; END IF;
  ELSE oid:=NEW."orderId"; END IF;
  SELECT * INTO delivery FROM "Order" WHERE id=oid;
  SELECT * INTO reservation FROM "Offer" WHERE "orderId"=oid AND phase IN ('PENDING','ASSIGNED');
  IF (delivery.status IN ('READY','PICKED_UP') AND delivery.rider IS NOT NULL
      AND (reservation.phase IS DISTINCT FROM 'ASSIGNED' OR reservation.rider IS DISTINCT FROM delivery.rider))
    OR (reservation.phase='ASSIGNED' AND (delivery.status NOT IN ('READY','PICKED_UP') OR delivery.rider IS DISTINCT FROM reservation.rider))
    OR (reservation.phase='PENDING' AND (delivery.status<>'READY' OR delivery.rider IS NOT NULL))
    OR (delivery.status IN ('PICKED_UP','DELIVERED') AND delivery.rider IS NULL)
    OR (delivery.rider IS NOT NULL AND NOT EXISTS (
      SELECT FROM "Offer" WHERE "orderId"=oid AND rider=delivery.rider AND "acceptedAt" IS NOT NULL))
    THEN RAISE EXCEPTION 'Order and reservation disagree'; END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER check_offer_commit AFTER INSERT OR UPDATE ON "Offer"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_delivery();
CREATE CONSTRAINT TRIGGER check_order_commit AFTER INSERT OR UPDATE OF rider,status ON "Order"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_delivery();

COMMIT;
