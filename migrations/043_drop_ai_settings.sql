-- Chunk L3: the AI call is now made from the browser, so the server's AI settings row is no longer used. 004 and 005 are left as they were.
-- The grants on the table go with it. The audit_log rows already written for 'ai.settings' and the AI calls stay (the log is append-only).
-- Prototype. Synthetic data only. Not for clinical use.
DROP TABLE IF EXISTS ai_settings;
