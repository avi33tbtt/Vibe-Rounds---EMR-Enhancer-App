-- Task D19e: ONE review decision per rule pack pin (ED-114, ED-115). "Approved" is derived from this table, never stored on the pin.
-- Approving a pin enables nothing and runs nothing: parameters stay disabled (D23) and the runner is D20.
-- The reviewer must be an informatician, never the pin's creator and never the pack's accepter (Studio rule 8).
-- Nothing is updated or deleted. emr_app has SELECT and INSERT only. Prototype. Synthetic data only. Not for clinical use.

CREATE TABLE rule_pack_pin_reviews (
  id          serial PRIMARY KEY,
  pin_id      integer NOT NULL UNIQUE REFERENCES rule_pack_pins(id),
  reviewer_id integer NOT NULL REFERENCES users(id),
  decision    text NOT NULL CHECK (decision IN ('approve','reject')),
  reason      text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION rule_pack_pin_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; r text;
BEGIN
  SELECT pin.created_by AS pinner, rp.created_by AS accepter INTO p FROM rule_pack_pins pin JOIN rule_packs rp ON rp.id = pin.rule_pack_id WHERE pin.id = NEW.pin_id;
  SELECT role INTO r FROM users WHERE id = NEW.reviewer_id;
  IF r IS DISTINCT FROM 'informatician' THEN RAISE EXCEPTION 'only an informatician can review a pin'; END IF;
  IF NEW.reviewer_id IN (p.pinner, p.accepter) THEN RAISE EXCEPTION 'a reviewer cannot be the person who pinned or accepted the rule pack'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rule_pack_pin_reviews_guard BEFORE INSERT ON rule_pack_pin_reviews FOR EACH ROW EXECUTE FUNCTION rule_pack_pin_review_guard();

CREATE TRIGGER rule_pack_pin_reviews_no_change   BEFORE UPDATE OR DELETE ON rule_pack_pin_reviews FOR EACH ROW       EXECUTE FUNCTION forbid_change();
CREATE TRIGGER rule_pack_pin_reviews_no_truncate BEFORE TRUNCATE         ON rule_pack_pin_reviews FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

GRANT SELECT, INSERT ON rule_pack_pin_reviews TO emr_app;
GRANT USAGE ON SEQUENCE rule_pack_pin_reviews_id_seq TO emr_app;
