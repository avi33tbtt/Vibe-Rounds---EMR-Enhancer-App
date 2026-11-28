'use strict';
// Task D20b: POST /api/cases/:id/rule-run. Needs PostgreSQL (TEST_DATABASE_URL, a scratch database). Prototype. Synthetic data only. Not for clinical use.
// Fixtures as in rule-pack-review.test.js: a package pathway and a synthetic data-quality pack, pinned and reviewed through the real routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client, reviewers } = require('./helpers');
const { conceptMap } = require('../rule-run-route');

const SECRET = 'test-secret-test-secret-test-secret-1234';
let env, C, R, seq = 0;
test.before(async () => { env = await setup({ contextSecret: SECRET, contextNow: () => new Date('2026-11-29T08:00:00.000Z') }); C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); R = await reviewers(env.base); });
test.after(async () => { await env.close(); });

const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const art = doc => ({ checksum: C.checksumOf(C.canonicalize(doc).text), document: doc });
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }] };
const el = (id, concept, fid) => ({ manifest: man(id, 'contextual-element', 'Alpha'), intent: { purpose: 'Record information.' }, provenance: { origin: 'x', basis: 'Synthetic basis.' },
  fields: [{ key: 'f', label: 'Field', type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc(concept), 'x-emrFieldId': fid }] });
const pw = (id, ...ids) => ({ manifest: man(id, 'pathway', 'Run test path'), scope: 'Scope.', elements: ids.map(i => ({ id: i, type: 'contextual-element', range: '0.1.0' })), stages: [],
  entryForm: { sections: [{ id: 'main', label: 'Main', items: ids.map(i => ({ kind: 'element', element: i })) }] }, contexts: [{ id: 'ctx', label: 'Context', elements: ids }] });
const T = (id, expect, enables) => ({ id, rule: 'gapRule', fixture: 'gap-' + id, synthetic: true, enables: enables.map(parameter => ({ parameter, testOnly: true })), expect });
const PACK = { manifest: man('t.dq-pack', 'rule-pack', 'Synthetic data-quality pack'), class: 'data-quality', scope: { pathways: [{ id: 't.pathway', type: 'pathway', version: '0.1.0' }] },
  inputs: [{ id: 'recA', concept: 'pulse-rate', read: 'latest' }, { id: 'recB', concept: 'pulse-rate', read: 'latest' }],
  parameters: [{ id: 'gap', label: 'Longest gap between records', kind: 'interval', units: ['d'], enabledByDefault: false, suppliedBy: 'Local clinician' }],
  rules: [{ id: 'gapRule', kind: 'stale', severity: 'info', message: { template: 'The {concept} records are further apart than {parameter}.' },
    when: { op: 'gt', args: [{ op: 'time-diff', args: [{ ref: 'input', id: 'recA' }, { ref: 'input', id: 'recB' }] }, { ref: 'parameter', id: 'gap' }] } }],
  tests: [T('fires', 'fires', ['gap']), T('quiet', 'does-not-fire', ['gap']), T('off', 'not-evaluated', []), T('na', 'not-evaluated', ['gap'])],
  provenance: { origin: 'Synthetic', basis: 'Synthetic basis for tests.' }, sourceNote: 'Synthetic demo content.' };

// pathway published, rule pack accepted and pinned; decision 'approve', 'reject' or null (left unreviewed); a case with the pathway applied. Returns { caseId, pathwayId }.
async function fixture(decision) {
  const tag = 'rr' + (++seq), d = await as('doctor1'), admin = await as('admin1');
  const st = await d.post('/api/import/packages', { format: 'ccis-package-bundle/1', artefacts: [TERMS, el(tag + '.a', 'pulse-rate', 'hr_bpm'), pw(tag + '.path', tag + '.a')].map(art) });
  assert.equal(st.status, 201, JSON.stringify(st.body));
  const setP = st.body.import.proposals.find(p => p.kind === 'set');
  const sr = await d.post(`/api/import/package-proposals/${setP.id}/accept`, { rowVersion: 1 }); assert.equal(sr.status, 200, JSON.stringify(sr.body));
  assert.equal((await d.post(`/api/element-sets/${sr.body.setId}/versions/1/submit`, {})).status, 200);
  for (const inf of [R.inf1, R.inf2]) { const a = await inf.post(`/api/element-sets/${sr.body.setId}/versions/1/approve`, { reason: 'Test approval' }); if (a.body.status === 'reviewed') break; }
  assert.equal((await admin.post(`/api/element-sets/${sr.body.setId}/versions/1/publish`, {})).status, 200);
  const pr = await d.post(`/api/import/package-proposals/${st.body.import.proposals.find(p => p.kind === 'pathway').id}/accept-pathway`, { rowVersion: 1 }); assert.equal(pr.status, 200, JSON.stringify(pr.body));
  assert.equal((await admin.post(`/api/pathways/${pr.body.pathwayId}/versions/1/publish`, {})).status, 200);
  const doc = JSON.parse(JSON.stringify(PACK)); doc.manifest.id = tag + '.rp'; doc.scope.pathways[0].id = tag + '.path';
  const rs = await d.post('/api/import/rule-packs', { format: 'ccis-package-bundle/1', artefacts: [{ manifest: man(tag + '.path', 'pathway', 'Stub') }, doc].map(art) });
  const ra = await d.post(`/api/import/rule-pack-proposals/${rs.body.import.proposals[0].id}/accept`, { rowVersion: 1 }); assert.equal(ra.status, 200, JSON.stringify(ra.body));
  const pin = await d.post(`/api/rule-packs/${ra.body.rulePackId}/pins`, { pathwayVersionId: pr.body.versionId }); assert.equal(pin.status, 200, JSON.stringify(pin.body));
  if (decision) assert.equal((await R.inf1.post(`/api/rule-pack-pins/${pin.body.pinId}/${decision}`, { reason: 'Reviewed.' })).status, 200);
  const p = await d.post('/api/patients', { name: 'Run Patient ' + tag, mrn: 'RR-' + seq, dob: '1980-01-01', sex: 'F' });
  const k = await d.post(`/api/patients/${p.body.patient.id}/cases`, { title: 'Run case' });
  const ap = await d.post(`/api/cases/${k.body.case.id}/applied-pathways`, { pathwayId: pr.body.pathwayId, version: 1 }); assert.equal(ap.status, 201, JSON.stringify(ap.body));
  return { caseId: k.body.case.id, packId: ra.body.rulePackId, d };
}
const run = (c, id, body) => c.post(`/api/cases/${id}/rule-run`, body || {});
const count = async t => Number((await env.pool.query(`SELECT count(*) n FROM ${t}`)).rows[0].n);

test('1. an approved pin runs: the pack is in the result, the threshold rule is not evaluated, no value leaves', async () => {
  const x = await fixture('approve'), r = await run(x.d, x.caseId);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ran.length, 1);
  assert.equal(r.body.ran[0].packId, x.packId); assert.equal(r.body.ran[0].ok, true); assert.ok(r.body.ran[0].notEvaluated.some(id => id.endsWith('gapRule')), JSON.stringify(r.body.ran[0]));
  assert.match(r.body.envelopeSha256, /^[0-9a-f]{64}$/);
});
test('2. a pin that was never reviewed is not run', async () => { const x = await fixture(null), r = await run(x.d, x.caseId); assert.equal(r.status, 200); assert.deepEqual(r.body.ran, []); });
test('3. a rejected pin is not run', async () => { const x = await fixture('reject'), r = await run(x.d, x.caseId); assert.equal(r.status, 200); assert.deepEqual(r.body.ran, []); });
test('4. an unknown or malformed case id is 404', async () => { const d = await as('doctor1'); assert.equal((await run(d, 999999)).status, 404); assert.equal((await run(d, 'abc')).status, 404); });
test('5. a query parameter or a body field is refused with 400', async () => {
  const x = await fixture('approve');
  assert.equal((await x.d.post(`/api/cases/${x.caseId}/rule-run?asOf=2020-01-01`, {})).status, 400); assert.equal((await run(x.d, x.caseId, { asOf: '2020-01-01' })).status, 400);
});
test('6. a nurse is refused', async () => { const x = await fixture('approve'), n = await as('nurse1'); assert.equal((await run(n, x.caseId)).status, 403); });
test('7. the audit row has counts and the hash, and no rule text or value', async () => {
  const x = await fixture('approve'); assert.equal((await run(x.d, x.caseId)).status, 200);
  const au = (await env.pool.query("SELECT username, detail FROM audit_log WHERE action = 'rule.run' ORDER BY id DESC LIMIT 1")).rows[0];
  assert.equal(au.username, 'doctor1'); assert.deepEqual(Object.keys(au.detail).sort(), ['envelopeSha256', 'notEvaluated', 'packs', 'prompts']); assert.equal(au.detail.packs, 1);
});
test('8. nothing is written but the audit row; the concept map follows envelope.js ids', async () => {
  const x = await fixture('approve'), before = [await count('observations'), await count('context_exports'), await count('rule_pack_pins')];
  assert.equal((await run(x.d, x.caseId)).status, 200); assert.deepEqual([await count('observations'), await count('context_exports'), await count('rule_pack_pins')], before);
  assert.deepEqual(conceptMap([{ slug: 'Vitals_Set', definition_json: { fields: [{ id: 'hr_bpm', concept: 'pulse-rate' }, { id: 'bad id', concept: 'x' }, { id: 'n', concept: 7 }] } }]), { 'vitals-set.hr-bpm': 'pulse-rate' });
});
