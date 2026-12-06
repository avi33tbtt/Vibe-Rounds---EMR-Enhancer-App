'use strict';
// The fixed code catalogue, the verify callback and the FHIR mappers together. Pure: no database, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const CE = require('../clinical-elements');
const { buildFhirMedicationRequests, checkMedicationRequest } = require('../fhir-medication-request');
const { buildFhirServiceRequests, checkServiceRequest } = require('../fhir-service-request');
const { buildFhirAllergies, checkAllergy } = require('../fhir-allergy');
const { buildEnvelope } = require('../envelope');

test('the catalogue has 50 RxNorm drugs, 25 LOINC tests and 5 SNOMED CT allergens, each with its own local code', () => {
  assert.equal(CE.list('drug').length, 50); assert.equal(CE.list('test').length, 25); assert.equal(CE.list('allergen').length, 5);
  for (const e of CE.list()) { assert.equal(e.local.code, `vr.${e.kind}.${e.key}`); assert.equal(e.standard.system, CE.SYSTEMS[e.kind]); }
  assert.ok(Object.isFrozen(CE.list()[0]), 'entries are read only');
});
test('validate refuses a bad file: wrong system, duplicate key, non-boolean confirmed', () => {
  const ok = { kind: 'drug', key: 'x1', local: { code: 'vr.drug.x1', display: 'X' }, standard: { system: CE.SYSTEMS.drug, code: '1', display: 'x' }, confirmed: false };
  assert.doesNotThrow(() => CE.validate({ elements: [ok] }));
  assert.throws(() => CE.validate({ elements: [{ ...ok, standard: { ...ok.standard, system: 'http://loinc.org' } }] }));
  assert.throws(() => CE.validate({ elements: [ok, ok] }));
  assert.throws(() => CE.validate({ elements: [{ ...ok, confirmed: 'yes' }] }));
});
test('a user local code always lives under vr.user. and is validated', () => {
  assert.equal(CE.normalizeUserCode(' MyDrug-1 ').value, 'vr.user.mydrug-1');
  assert.equal(CE.normalizeUserCode('vr.user.abc').value, 'vr.user.abc');
  for (const bad of ['', ' ', '-x', 'a b', 'x'.repeat(49), 5, null]) assert.ok(CE.normalizeUserCode(bad).error, String(bad));
  assert.ok(!CE.normalizeUserCode('vr.drug.paracetamol').error, 'it is only a suffix under vr.user., never the catalogue code itself');
  assert.equal(CE.normalizeUserCode('vr.drug.paracetamol').value, 'vr.user.vr.drug.paracetamol');
});
test('verify: standard mode gives a Coding only for a confirmed entry; local mode and free text give none', () => {
  const unconfirmed = CE.get('paracetamol', 'drug');
  assert.equal(unconfirmed.confirmed, false, 'nothing is shipped as confirmed: no code was checked against a terminology server');
  const row = { element_key: 'paracetamol' };
  assert.equal(CE.verifyFor('drug', 'standard')(row), null);
  const c = CE.verifyFor('drug', 'standard', { allowUnconfirmed: true })(row);
  assert.deepEqual(Object.keys(c).sort(), ['code', 'display', 'system']); assert.equal(c.system, CE.SYSTEMS.drug);
  assert.equal(CE.verifyFor('drug', 'local', { allowUnconfirmed: true })(row), null);
  assert.equal(CE.verifyFor('drug', 'standard', { allowUnconfirmed: true })({ local_code: 'vr.user.x' }), null);
  assert.equal(CE.verifyFor('drug', 'standard', { allowUnconfirmed: true })({ element_key: 'penicillin' }), null, 'a key of another kind is not a drug');
});
const med = (o = {}) => ({ id: 1, term_id: null, element_key: null, medication: 'Paracetamol', dose_text: '500 mg', route_text: 'oral', frequency_text: 'tds', status: 'active', ordered_at: '2026-12-01T10:00:00Z', ...o });
test('medication export: coded in standard mode, text only in local mode, never for a local term or user code', () => {
  const o = { allowUnconfirmed: true };
  const std = buildFhirMedicationRequests({ patientRef: 'Patient/1', rows: [med({ element_key: 'paracetamol' })], verify: CE.verifyFor('drug', 'standard', o) });
  assert.equal(std.resources[0].medicationCodeableConcept.coding[0].system, CE.SYSTEMS.drug); assert.deepEqual(checkMedicationRequest(std.resources[0]), []);
  const loc = buildFhirMedicationRequests({ patientRef: 'Patient/1', rows: [med({ element_key: 'paracetamol' })], verify: CE.verifyFor('drug', 'local', o) });
  assert.equal(loc.resources[0].medicationCodeableConcept.coding, undefined);
  const term = buildFhirMedicationRequests({ patientRef: 'Patient/1', rows: [med({ term_id: 3 })], verify: () => ({ system: 'x', code: 'y' }) });
  assert.equal(term.resources[0].medicationCodeableConcept.coding, undefined); assert.equal(term.counts.codingsOmitted, 1);
  const user = buildFhirMedicationRequests({ patientRef: 'Patient/1', rows: [med({ local_code: 'vr.user.abc' })], verify: CE.verifyFor('drug', 'standard', o) });
  assert.equal(user.resources[0].medicationCodeableConcept.coding, undefined);
});
test('service request export: LOINC in standard mode; cancelled is revoked; entered in error is kept', () => {
  const inv = (o = {}) => ({ id: 1, term_id: null, element_key: 'sodium', test_name: 'Sodium', priority: 'routine', clinical_info: null, status: 'active', ordered_at: '2026-12-01T10:00:00Z', ...o });
  const r = buildFhirServiceRequests({ patientRef: 'Patient/1', rows: [inv(), inv({ id: 2, status: 'cancelled', cancelled_by: 'doc', cancelled_at: '2026-12-01T11:00:00Z', cancel_reason: 'dup' }),
    inv({ id: 3, status: 'entered_in_error', error_by: 'doc', error_at: '2026-12-01T12:00:00Z', error_reason: 'wrong patient' })], verify: CE.verifyFor('test', 'standard', { allowUnconfirmed: true }) });
  assert.deepEqual(r.resources.map(x => x.status), ['active', 'revoked', 'entered-in-error']);
  assert.equal(r.resources[0].code.coding[0].system, 'http://loinc.org');
  for (const x of r.resources) assert.deepEqual(checkServiceRequest(x), []);
  assert.equal(r.counts.exported, 3);
});
test('allergy export: SNOMED CT in standard mode', () => {
  const r = buildFhirAllergies({ patientRef: 'Patient/1', rows: [{ id: 1, element_key: 'penicillin', substance: 'Penicillin', status: 'active', recorded_at: '2026-12-01T10:00:00Z' }], verify: CE.verifyFor('allergen', 'standard', { allowUnconfirmed: true }) });
  assert.equal(r.resources[0].code.coding[0].system, 'http://snomed.info/sct'); assert.deepEqual(checkAllergy(r.resources[0]), []);
});
test('the CCIS envelope carries a catalogue code in concept.codes, and nothing changes for a row without one', () => {
  const base = { caseRow: { id: 1 }, pins: { sets: [], pathways: [] }, observations: [], exportedAt: '2026-12-01T10:00:00Z', producerVersion: '0.1.0', refSecret: 'x'.repeat(32) };
  const al = [{ id: 1, status: 'active', onset_date: null, recorded_at: '2026-12-01T10:00:00Z', recorded_role: 'doctor', element_key: 'penicillin' }, { id: 2, status: 'active', onset_date: null, recorded_at: '2026-12-01T10:00:00Z', recorded_role: 'doctor' }];
  const codeFor = { allergy: r => (r.element_key ? { system: CE.SYSTEMS.allergen, code: '373270004', verified: false } : null) };
  const e = buildEnvelope({ ...base, allergies: al, codeFor });
  assert.deepEqual(e.allergies[0].concept.codes, [{ system: CE.SYSTEMS.allergen, code: '373270004', verification: 'unverified' }]);
  assert.deepEqual(e.allergies[1].concept.codes, []);
  assert.equal(e['x-emr'].withheld.unclassifiedAllergies, 1); assert.equal(e['x-emr'].withheld.codedAllergies, 1);
  const plain = buildEnvelope({ ...base, allergies: al });
  assert.deepEqual(plain.allergies.map(a => a.concept.codes), [[], []]);
});
