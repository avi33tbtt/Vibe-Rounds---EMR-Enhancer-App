-- Task D19d: a PIN ties an accepted rule pack (038) to one PUBLISHED pathway version (ED-112, ED-113).
-- A pin is a claim, not an approval: approval is a separate append-only table in D19e, and nothing runs a rule before D20.
-- `concepts` holds the input concept keys that were checked against the pathway's member set fields at pin time.
-- Nothing is updated or deleted. emr_app has SELECT and INSERT only. Prototype. Synthetic data only. Not for clinical use.

CREATE TABLE rule_pack_pins (
  id                 serial PRIMARY KEY,
  rule_pack_id       integer NOT NULL REFERENCES rule_packs(id),
  pathway_version_id integer NOT NULL REFERENCES pathway_versions(id),
  concepts           jsonb NOT NULL CHECK (jsonb_typeof(concepts) = 'array'),
  created_by         integer NOT NULL REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (rule_pack_id, pathway_version_id)
);

-- Only a published pathway version that came from a package (it has a source) can be pinned to.
CREATE FUNCTION rule_pack_pin_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v record;
BEGIN
  SELECT status, source_artefact_id INTO v FROM pathway_versions WHERE id = NEW.pathway_version_id;
  IF v.status IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'a rule pack can only be pinned to a published pathway version'; END IF;
  IF v.source_artefact_id IS NULL THEN RAISE EXCEPTION 'a rule pack can only be pinned to a pathway version that came from a package'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rule_pack_pins_insert_guard BEFORE INSERT ON rule_pack_pins FOR EACH ROW EXECUTE FUNCTION rule_pack_pin_insert_guard();

CREATE TRIGGER rule_pack_pins_no_change   BEFORE UPDATE OR DELETE ON rule_pack_pins FOR EACH ROW       EXECUTE FUNCTION forbid_change();
CREATE TRIGGER rule_pack_pins_no_truncate BEFORE TRUNCATE         ON rule_pack_pins FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

GRANT SELECT, INSERT ON rule_pack_pins TO emr_app;
GRANT USAGE ON SEQUENCE rule_pack_pins_id_seq TO emr_app;
