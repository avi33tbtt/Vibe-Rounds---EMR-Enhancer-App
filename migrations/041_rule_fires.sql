-- Task D21: a log of rule prompts. One row per prompt shown by a rule run (D20b): rule id, pack version and checksum, record refs, the envelope hash, who ran it.
-- It holds no value, label, note or message text (ED-125). Append-only: no update, no delete, no truncate. emr_app has SELECT and INSERT only.
-- Prototype. Synthetic data only. Not for clinical use.
CREATE TABLE rule_fires (
  id            bigserial PRIMARY KEY,
  case_id       integer NOT NULL REFERENCES clinical_cases(id),
  rule_pack_id  integer NOT NULL REFERENCES rule_packs(id),
  rule_id       text NOT NULL CHECK (length(rule_id) BETWEEN 1 AND 200),
  pack_version  text NOT NULL CHECK (length(pack_version) BETWEEN 1 AND 100),
  pack_checksum text NOT NULL CHECK (pack_checksum ~ '^sha256:[0-9a-f]{64}$'),
  record_refs   jsonb NOT NULL CHECK (jsonb_typeof(record_refs) = 'array' AND jsonb_array_length(record_refs) <= 200),
  run_sha256    text NOT NULL CHECK (run_sha256 ~ '^[0-9a-f]{64}$'),
  fired_by      integer NOT NULL REFERENCES users(id),   -- from the session, never from the request
  fired_at      timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX rule_fires_case_idx ON rule_fires (case_id, id DESC);

-- every record ref is a short plain string such as ob-3 (never free text)
CREATE FUNCTION rule_fires_refs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(NEW.record_refs) LOOP
    IF jsonb_typeof(r) <> 'string' OR (r #>> '{}') !~ '^[a-z]{1,4}-[0-9a-z]{1,20}$' THEN RAISE EXCEPTION 'a record ref must be a short id such as ob-3'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER rule_fires_refs_guard BEFORE INSERT ON rule_fires FOR EACH ROW EXECUTE FUNCTION rule_fires_refs_guard();

CREATE TRIGGER rule_fires_no_change   BEFORE UPDATE OR DELETE ON rule_fires FOR EACH ROW       EXECUTE FUNCTION forbid_change();
CREATE TRIGGER rule_fires_no_truncate BEFORE TRUNCATE         ON rule_fires FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

GRANT SELECT, INSERT ON rule_fires TO emr_app;
GRANT USAGE ON SEQUENCE rule_fires_id_seq TO emr_app;
