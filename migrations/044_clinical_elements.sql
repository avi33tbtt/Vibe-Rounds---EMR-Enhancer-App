-- Fixed clinical code catalogue support (shared/clinical-elements.json) and the server-wide code mode.
-- element_key: a key of the fixed catalogue (checked by the server against the file; the database only checks its shape).
-- local_code:  a code the clinician assigned to a FREE-TEXT entry; always "vr.user.<code>", never exported as a FHIR Coding.
-- A row has at most one of: a local term (term_id), a catalogue key, or a user local code. Both columns are set at insert and never updated
-- (the app role has no UPDATE grant on them), like every other content column.
ALTER TABLE medication_orders     ADD COLUMN element_key text CHECK (element_key IS NULL OR element_key ~ '^[a-z][a-z0-9_]{1,47}$'),
                                  ADD COLUMN local_code  text CHECK (local_code  IS NULL OR local_code  ~ '^vr\.user\.[a-z0-9][a-z0-9._-]{0,47}$'),
                                  ADD CONSTRAINT medication_orders_one_code  CHECK (num_nonnulls(term_id, element_key, local_code) <= 1);
ALTER TABLE investigation_orders  ADD COLUMN element_key text CHECK (element_key IS NULL OR element_key ~ '^[a-z][a-z0-9_]{1,47}$'),
                                  ADD COLUMN local_code  text CHECK (local_code  IS NULL OR local_code  ~ '^vr\.user\.[a-z0-9][a-z0-9._-]{0,47}$'),
                                  ADD CONSTRAINT investigation_orders_one_code CHECK (num_nonnulls(term_id, element_key, local_code) <= 1);
ALTER TABLE patient_allergies     ADD COLUMN element_key text CHECK (element_key IS NULL OR element_key ~ '^[a-z][a-z0-9_]{1,47}$'),
                                  ADD COLUMN local_code  text CHECK (local_code  IS NULL OR local_code  ~ '^vr\.user\.[a-z0-9][a-z0-9._-]{0,47}$'),
                                  ADD CONSTRAINT patient_allergies_one_code  CHECK (num_nonnulls(element_key, local_code) <= 1);

CREATE TABLE app_settings (
  key        text PRIMARY KEY CHECK (key = 'code_mode'),
  value      text NOT NULL CHECK (value IN ('standard', 'local')),
  updated_by integer REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
GRANT SELECT, INSERT ON app_settings TO emr_app;
GRANT UPDATE (value, updated_by, updated_at) ON app_settings TO emr_app;
