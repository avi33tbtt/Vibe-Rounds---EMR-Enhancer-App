-- Task D22a: a clinician dismisses ONE logged rule prompt (rule_fires, D21) with a reason. The next run logs a new prompt, which is shown again (ED-126).
-- Append-only: no update, no delete, no truncate. emr_app has SELECT and INSERT only. A dismissal changes no rule, pack or pin.
-- Prototype. Synthetic data only. Not for clinical use.
CREATE TABLE rule_dismissals (
  id            bigserial PRIMARY KEY,
  rule_fire_id  bigint NOT NULL UNIQUE REFERENCES rule_fires(id),
  reason        text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  dismissed_by  integer NOT NULL REFERENCES users(id),   -- from the session, never from the request
  dismissed_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TRIGGER rule_dismissals_no_change   BEFORE UPDATE OR DELETE ON rule_dismissals FOR EACH ROW       EXECUTE FUNCTION forbid_change();
CREATE TRIGGER rule_dismissals_no_truncate BEFORE TRUNCATE         ON rule_dismissals FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

GRANT SELECT, INSERT ON rule_dismissals TO emr_app;
GRANT USAGE ON SEQUENCE rule_dismissals_id_seq TO emr_app;
