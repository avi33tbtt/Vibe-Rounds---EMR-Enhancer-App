-- Task D19b: an ACCEPTED rule pack, kept as an immutable, INERT draft (ED-107).
-- Nothing reads a row here as a rule: a pin to a published pathway version, a second person's approval (D19d) and the runner (D20) come later, in other tables.
-- Every row comes from one staged, ready proposal, re-checked on accept (checksum and ED-6 policy, ED-109). Source columns say where it came from.
-- Nothing is updated or deleted. emr_app has SELECT and INSERT only. Prototype. Synthetic data only. Not for clinical use.

CREATE TABLE rule_packs (
  id                 serial PRIMARY KEY,
  slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  title              text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  class              text NOT NULL CHECK (class = 'data-quality'),
  pack               jsonb NOT NULL CHECK (jsonb_typeof(pack) = 'object'),
  source_artefact_id text NOT NULL CHECK (length(source_artefact_id) BETWEEN 1 AND 200),
  source_version     text NOT NULL CHECK (length(source_version) BETWEEN 1 AND 100),
  source_checksum    text NOT NULL CHECK (source_checksum ~ '^[0-9a-f]{64}$'),
  created_by         integer NOT NULL REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (source_artefact_id, source_version, source_checksum)
);

CREATE TRIGGER rule_packs_no_change   BEFORE UPDATE OR DELETE ON rule_packs FOR EACH ROW       EXECUTE FUNCTION forbid_change();
CREATE TRIGGER rule_packs_no_truncate BEFORE TRUNCATE         ON rule_packs FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

GRANT SELECT, INSERT ON rule_packs TO emr_app;
GRANT USAGE ON SEQUENCE rule_packs_id_seq TO emr_app;
