'use strict';
// Task D20a: the case snapshot and envelope builder, moved unchanged out of context.js so the rule-run route (D20b) reads the same rows.
// Read only. Selected columns keep names, drugs, doses, reasons and notes out (R3i, R4j, R5h). Never reads audit_log, never writes.
const PKG = require('./package.json');
const { buildEnvelope } = require('./envelope');
const CE = require('./clinical-elements');
const { getCodeMode } = require('./code-settings');

const MAX_OBSERVATIONS = 50000;

// Returns null when the case does not exist, else the raw row sets of one consistent snapshot.
async function loadCaseContext(pool, caseId) {
  const c = await pool.connect();
  try {
      await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');   // one consistent snapshot of the case
      if (!(await c.query('SELECT 1 FROM clinical_cases WHERE id = $1', [caseId])).rows.length) { await c.query('ROLLBACK'); return null; }
      const q = (sql, p) => c.query(sql, p).then(r => r.rows);
      const sets = await q(`SELECT a.id, s.slug, v.version, v.definition_json, a.state, v.source_artefact_id, v.source_version, v.source_checksum
                              FROM case_applied_sets a JOIN element_set_versions v ON v.id = a.element_set_version_id JOIN element_sets s ON s.id = a.element_set_id
                             WHERE a.case_id = $1 ORDER BY a.id`, [caseId]);
      const pathways = await q(`SELECT ap.id, pw.slug, pv.version, pv.source_artefact_id, pv.source_version, pv.source_checksum FROM case_applied_pathways ap
                                  JOIN pathway_versions pv ON pv.id = ap.pathway_version_id JOIN pathways pw ON pw.id = ap.pathway_id WHERE ap.case_id = $1 ORDER BY ap.id`, [caseId]);
      const observations = await q(`SELECT o.id, o.applied_set_id, o.field_key, o.value_type, o.value_json, o.unit_display, o.effective_at, o.recorded_at, o.source_type, o.status, o.corrects_id, u.role AS recorded_role
                                      FROM observations o JOIN users u ON u.id = o.recorded_by WHERE o.case_id = $1 ORDER BY o.id LIMIT $2`, [caseId, MAX_OBSERVATIONS + 1]);
      const events = await q('SELECT id FROM clinical_events WHERE case_id = $1 ORDER BY id', [caseId]);   // only counted, never exported
      // R3i: the patient's problems and allergies. Only ids, status, onset date, recording time and role are selected: label, substance, reaction and reasons never leave the database.
      const listOf = (table, key = '') => q(`SELECT x.id,${key} x.status, to_char(x.onset_date, 'YYYY-MM-DD') AS onset_date, x.recorded_at, u.role AS recorded_role
                                   FROM ${table} x JOIN users u ON u.id = x.recorded_by
                                  WHERE x.patient_id = (SELECT patient_id FROM clinical_cases WHERE id = $1) ORDER BY x.id`, [caseId]);
      const problems = await listOf('patient_problems'), allergies = await listOf('patient_allergies', ' x.element_key,');
      // R4j: orders (status, ordering time and role only: no drug, dose, test name or reason) and results of the same patient. A result's value and unit are read only so the builder can accept a plain number; any other text is dropped there and counted.
      const orderList = table => q(`SELECT x.id, x.element_key, x.status, NULL::text AS onset_date, x.ordered_at AS recorded_at, u.role AS recorded_role
                                      FROM ${table} x JOIN users u ON u.id = x.ordered_by
                                     WHERE x.patient_id = (SELECT patient_id FROM clinical_cases WHERE id = $1) ORDER BY x.id`, [caseId]);
      const medicationOrders = await orderList('medication_orders'), investigationOrders = await orderList('investigation_orders');
      const results = await q(`SELECT r.id, r.replaces_result_id, r.value_text, r.unit_text, s.collected_at, r.recorded_at, u.role AS recorded_role
                                 FROM investigation_results r JOIN users u ON u.id = r.recorded_by LEFT JOIN investigation_specimens s ON s.id = r.specimen_id
                                WHERE r.patient_id = (SELECT patient_id FROM clinical_cases WHERE id = $1) ORDER BY r.id`, [caseId]);
      // R5h: administrations of the same patient. Outcome and times only: dose, reason and note text are never selected.
      const administrations = await q(`SELECT x.id, x.order_id, x.outcome, x.administered_at, x.recorded_at, x.status, u.role AS recorded_role
                                         FROM medication_administrations x JOIN users u ON u.id = x.recorded_by
                                        WHERE x.patient_id = (SELECT patient_id FROM clinical_cases WHERE id = $1) ORDER BY x.id`, [caseId]);
      const codeMode = await getCodeMode(c);   // the server-wide code mode: decides whether a catalogue code goes into the envelope
      await c.query('COMMIT');
    return { codeMode, administrations, sets, pathways, observations, events, problems, allergies, medicationOrders, investigationOrders, results };
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw e;
  } finally { c.release(); }
}

// May throw EnvelopeError.
// A row's fixed-catalogue code for the envelope: only in standard mode, only a usable (confirmed) entry. `verified` follows the catalogue's own `confirmed` flag.
const codeForKind = (kind, mode) => row => {
  if (mode !== 'standard' || !row || !row.element_key) return null;
  const e = CE.get(row.element_key, kind), c = CE.standardCoding(e, { allowUnconfirmed: CE.allowUnconfirmed() });
  return c ? { system: c.system, code: c.code, verified: e.confirmed === true } : null;
};
function buildCaseEnvelope(rows, { caseId, now, producerVersion, secret }) {
  return buildEnvelope({ caseRow: { id: caseId }, pins: { sets: rows.sets, pathways: rows.pathways }, observations: rows.observations, events: rows.events, problems: rows.problems, allergies: rows.allergies, medicationOrders: rows.medicationOrders, investigationOrders: rows.investigationOrders, results: rows.results, administrations: rows.administrations,
                         codeFor: { allergy: codeForKind('allergen', rows.codeMode), medication: codeForKind('drug', rows.codeMode), investigation: codeForKind('test', rows.codeMode) },
                         exportedAt: now(), producerVersion: producerVersion || PKG.version, refSecret: secret });
}

module.exports = { loadCaseContext, buildCaseEnvelope, MAX_OBSERVATIONS };
