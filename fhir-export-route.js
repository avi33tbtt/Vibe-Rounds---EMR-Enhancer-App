'use strict';
// Read-only FHIR R4 export of one patient's medication orders, investigation orders and allergies (the mappers are the pure fhir-*.js files).
// The verify(row) callback comes from the fixed catalogue: in "standard" mode a confirmed catalogue entry gives its RxNorm, LOINC or SNOMED CT Coding;
// in "local" mode, or for free text, a local term or a user local code, nothing does, so the export stays text. Local codes are never exported as a Coding.
// Audit: counts and the mode only, never names or text.
const { audit } = require('./audit');
const A = require('./auth');
const CE = require('./clinical-elements');
const { getCodeMode } = require('./code-settings');
const { buildFhirMedicationRequests, FhirExportError: E1 } = require('./fhir-medication-request');
const { buildFhirServiceRequests, FhirExportError: E2 } = require('./fhir-service-request');
const { buildFhirAllergies, FhirExportError: E3 } = require('./fhir-allergy');

const idParam = v => (/^\d{1,9}$/.test(String(v)) && +v >= 1 ? +v : null);
const MED = `SELECT o.id, o.term_id, o.element_key, o.local_code, o.medication, o.dose_text, o.route_text, o.frequency_text, o.indication_text, o.status, o.replaces_order_id, o.ordered_at,
  eu.username AS ended_by, o.ended_at, o.end_reason, xu.username AS error_by, o.error_at, o.error_reason
  FROM medication_orders o LEFT JOIN users eu ON eu.id = o.ended_by LEFT JOIN users xu ON xu.id = o.error_by WHERE o.patient_id = $1 ORDER BY o.id`;
const INV = `SELECT o.id, o.term_id, o.element_key, o.local_code, o.test_name, o.priority, o.clinical_info, o.status, o.ordered_at,
  cu.username AS cancelled_by, o.cancelled_at, o.cancel_reason, xu.username AS error_by, o.error_at, o.error_reason
  FROM investigation_orders o LEFT JOIN users cu ON cu.id = o.cancelled_by LEFT JOIN users xu ON xu.id = o.error_by WHERE o.patient_id = $1 ORDER BY o.id`;
const ALG = `SELECT p.id, p.element_key, p.local_code, p.substance, p.reaction, p.severity, to_char(p.onset_date, 'YYYY-MM-DD') AS onset_date, p.status, p.recorded_at,
  ru.username AS resolved_by, p.resolved_at, p.resolution_reason, xu.username AS error_by, p.error_at, p.error_reason
  FROM patient_allergies p LEFT JOIN users ru ON ru.id = p.resolved_by LEFT JOIN users xu ON xu.id = p.error_by WHERE p.patient_id = $1 ORDER BY p.id`;

function mountFhirExport(app, pool) {
  const one = (path, perm, kind, sql, build, action) => app.get(path, A.requirePerm(pool, perm), async (req, res) => {
    const pid = idParam(req.params.id);
    if (!pid || !(await pool.query('SELECT id FROM patients WHERE id = $1', [pid])).rows[0]) return res.status(404).json({ error: 'not_found' });
    const mode = await getCodeMode(pool);
    const rows = (await pool.query(sql, [pid])).rows;
    let out;
    try { out = build({ patientRef: 'Patient/' + pid, rows, verify: CE.verifyFor(kind, mode, { allowUnconfirmed: CE.allowUnconfirmed() }) }); }
    catch (e) { if (e instanceof E1 || e instanceof E2 || e instanceof E3) return res.status(422).json({ error: 'export_unmappable', message: e.message }); throw e; }
    await audit(pool, req, action, 'patient', pid, { mode, ...out.counts });
    res.set('Cache-Control', 'no-store').json({ codeMode: mode, counts: out.counts, bundle: { resourceType: 'Bundle', type: 'collection', entry: out.resources.map(resource => ({ resource })) } });
  });
  one('/api/patients/:id/fhir/medication-requests', 'orders:read', 'drug', MED, buildFhirMedicationRequests, 'fhir.export_medication_requests');
  one('/api/patients/:id/fhir/service-requests', 'orders:read', 'test', INV, buildFhirServiceRequests, 'fhir.export_service_requests');
  one('/api/patients/:id/fhir/allergies', 'allergies:read', 'allergen', ALG, buildFhirAllergies, 'fhir.export_allergies');
}
module.exports = { mountFhirExport };
