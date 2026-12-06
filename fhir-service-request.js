'use strict';
// FHIR R4 ServiceRequest export from the SERVER's investigation orders (investigation_orders). Pure: no database, clock, network or random.
// FHIR is the export boundary only; the order list stays the system of record. Same rules as fhir-medication-request.js:
//  - A Coding is emitted ONLY when the caller's `verify(row)` returns one. Default: none. A row that names a local test term (term_id) is never a Coding.
//  - Test name and clinical information are free text and are copied word for word. Nothing is parsed, suggested or filled in.
//  - Entered in error is never dropped (status entered-in-error, with a note). A cancelled order is status revoked, with the reason in a note.
//  - No user ids and no references to people are exported; names given by the caller appear only inside notes.
class FhirExportError extends Error { constructor(m) { super(m); this.name = 'FhirExportError'; } }

const ID_SYSTEM = 'urn:emr-enhancer:investigation-order';
const STATUS = { active: 'active', cancelled: 'revoked', entered_in_error: 'entered-in-error' };
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => (typeof v === 'string' && v.trim() ? v : null);
function iso(v, what) {
  const d = v instanceof Date ? v : new Date(v);
  if (v === null || v === undefined || Number.isNaN(d.getTime())) throw new FhirExportError(what + ' is not a valid time');
  return d.toISOString();
}

// rows: id, term_id, test_name, priority, clinical_info, status, ordered_at, cancelled_by, cancelled_at, cancel_reason, error_by, error_at, error_reason.
function buildFhirServiceRequests({ patientRef, rows, verify } = {}) {
  if (typeof patientRef !== 'string' || !patientRef.trim()) throw new FhirExportError('patientRef is required');
  if (!Array.isArray(rows)) throw new FhirExportError('rows must be a list');
  const verifier = typeof verify === 'function' ? verify : () => null;
  const counts = { exported: 0, cancelled: 0, enteredInError: 0, codingsOmitted: 0 };
  const resources = [];
  for (const p of [...rows].sort((a, b) => (Date.parse(a && a.ordered_at) - Date.parse(b && b.ordered_at)) || (Number(a && a.id) - Number(b && b.id)))) {
    if (!isObj(p)) throw new FhirExportError('a row must be an object');
    if (p.id === undefined || p.id === null) throw new FhirExportError('an order needs its id');
    if (!STATUS[p.status]) throw new FhirExportError('unknown status on order ' + p.id);
    if (!text(p.test_name)) throw new FhirExportError('order ' + p.id + ' has no test_name');
    if (!['routine', 'urgent'].includes(p.priority)) throw new FhirExportError('unknown priority on order ' + p.id);
    let c = null;
    if (p.term_id !== null && p.term_id !== undefined) counts.codingsOmitted++;      // names a local term: never a Coding
    else { try { c = verifier(p); } catch (e) { c = null; } }
    const ok = isObj(c) && typeof c.system === 'string' && c.system && typeof c.code === 'string' && c.code;
    if (c && !ok) counts.codingsOmitted++;
    const r = {
      resourceType: 'ServiceRequest',
      identifier: [{ system: ID_SYSTEM, value: String(p.id) }],
      status: STATUS[p.status],
      intent: 'order',
      priority: p.priority,
      code: ok ? { coding: [c.display ? { system: c.system, code: c.code, display: c.display } : { system: c.system, code: c.code }], text: p.test_name } : { text: p.test_name },
      subject: { reference: patientRef },
      authoredOn: iso(p.ordered_at, 'ordered_at of order ' + p.id),
    };
    const notes = [];
    if (text(p.clinical_info)) notes.push('Clinical information: ' + p.clinical_info);
    if (p.status === 'cancelled') {
      counts.cancelled++;
      notes.push('Cancelled (recorded by ' + (text(p.cancelled_by) || 'unknown') + (p.cancelled_at ? ' at ' + iso(p.cancelled_at, 'cancelled_at') : '') + ')' + (p.cancel_reason ? ': ' + p.cancel_reason : ''));
    } else if (p.status === 'entered_in_error') {
      counts.enteredInError++;
      notes.push('Entered in error by ' + (text(p.error_by) || 'unknown') + (p.error_at ? ' at ' + iso(p.error_at, 'error_at') : '') + (p.error_reason ? ': ' + p.error_reason : ''));
    }
    if (notes.length) r.note = notes.map(t => ({ text: t }));
    resources.push(r);
    counts.exported++;
  }
  return { resources, counts };
}

function checkServiceRequest(r) {
  const issues = [];
  if (!isObj(r) || r.resourceType !== 'ServiceRequest') return ['not a ServiceRequest'];
  for (const k of ['status', 'intent', 'subject', 'code']) if (r[k] === undefined || r[k] === null) issues.push('missing ' + k);
  if (r.code && r.code.coding) for (const c of r.code.coding) if (!c.system || !c.code) issues.push('a Coding without system or code');
  return issues;
}
module.exports = { buildFhirServiceRequests, checkServiceRequest, FhirExportError };
