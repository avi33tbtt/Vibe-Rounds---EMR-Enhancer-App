'use strict';
// Task D22a: POST /api/rule-fires/:id/dismiss and the dismissed field of the list. Needs PostgreSQL (TEST_DATABASE_URL, a scratch database). Prototype. Synthetic data only. Not for clinical use.
// Fixtures as in rule-pack-review.test.js: a package pathway and a synthetic data-quality pack, pinned and reviewed through the real routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client, reviewers } = require('./helpers');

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
  rules: [{ id: 'missingRule', kind: 'missing', severity: 'info', message: { template: 'No {concept} record was found.' }, when: { op: 'not', args: [{ op: 'is-present', args: [{ ref: 'input', id: 'recA' }] }] } },
    { id: 'gapRule', kind: 'stale', severity: 'info', message: { template: 'The {concept} records are further apart than {parameter}.' },
    when: { op: 'gt', args: [{ op: 'time-diff', args: [{ ref: 'input', id: 'recA' }, { ref: 'input', id: 'recB' }] }, { ref: 'parameter', id: 'gap' }] } }],
  tests: [{ id: 'mfires', rule: 'missingRule', fixture: 'm-fires', synthetic: true, enables: [], expect: 'fires' }, { id: 'mquiet', rule: 'missingRule', fixture: 'm-quiet', synthetic: true, enables: [], expect: 'does-not-fire' }, { id: 'mna', rule: 'missingRule', fixture: 'm-na', synthetic: true, enables: [], expect: 'not-evaluated' }, T('fires', 'fires', ['gap']), T('quiet', 'does-not-fire', ['gap']), T('off', 'not-evaluated', []), T('na', 'not-evaluated', ['gap'])],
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
const run = (c, id) => c.post(`/api/cases/${id}/rule-run`, {});
const list = (c, id) => c.get(`/api/cases/${id}/rule-fires`);
const dismiss = (c, id, body) => c.post(`/api/rule-fires/${id}/dismiss`, body);
const fire = async x => { assert.equal((await run(x.d, x.caseId)).status, 200); return (await env.pool.query('SELECT id FROM rule_fires WHERE case_id = $1 ORDER BY id DESC LIMIT 1', [x.caseId])).rows[0].id; };

test('1. dismiss writes a row; the user comes from the session, not the body', async () => {
  const x = await fixture('approve'), id = await fire(x), r = await dismiss(x.d, id, { reason: 'Known gap, reviewed with the team.' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = (await env.pool.query('SELECT d.*, u.username FROM rule_dismissals d JOIN users u ON u.id = d.dismissed_by WHERE d.id = $1', [r.body.dismissalId])).rows[0];
  assert.equal(row.username, 'doctor1'); assert.equal(String(row.rule_fire_id), String(id));
});
test('2. the list shows dismissed with the reason, and null for an undismissed prompt', async () => {
  const x = await fixture('approve'); await run(x.d, x.caseId); const ids = (await env.pool.query('SELECT id FROM rule_fires WHERE case_id = $1 ORDER BY id', [x.caseId])).rows;
  assert.equal((await dismiss(x.d, ids[0].id, { reason: 'Because.' })).status, 200);
  const l = (await list(x.d, x.caseId)).body.ruleFires, d = l.find(r => String(r.id) === String(ids[0].id));
  assert.equal(d.dismissed.by, 'doctor1'); assert.equal(d.dismissed.reason, 'Because.');
  if (ids.length > 1) assert.equal(l.find(r => String(r.id) === String(ids[1].id)).dismissed, null);
});
test('3. a second dismissal of the same prompt is 409 already_dismissed', async () => {
  const x = await fixture('approve'), id = await fire(x); assert.equal((await dismiss(x.d, id, { reason: 'One.' })).status, 200);
  const r = await dismiss(x.d, id, { reason: 'Two.' }); assert.equal(r.status, 409); assert.equal(r.body.error, 'already_dismissed');
});
test('4. a blank reason, a long reason, a missing reason and an extra key are 400', async () => {
  const x = await fixture('approve'), id = await fire(x);
  for (const b of [{ reason: '   ' }, { reason: 'x'.repeat(1001) }, {}, { reason: 'ok', dismissedBy: 'mallory' }]) assert.equal((await dismiss(x.d, id, b)).status, 400, JSON.stringify(b).slice(0, 40));
  assert.equal(Number((await env.pool.query('SELECT count(*) n FROM rule_dismissals WHERE rule_fire_id = $1', [id])).rows[0].n), 0);
});
test('5. a nurse is refused; an unknown prompt is 404', async () => {
  const x = await fixture('approve'), id = await fire(x), n = await as('nurse1');
  assert.equal((await dismiss(n, id, { reason: 'x' })).status, 403); assert.equal((await dismiss(x.d, 999999, { reason: 'x' })).status, 404);
});
test('6. the audit row has ids and the reason length, never the reason text', async () => {
  const x = await fixture('approve'), id = await fire(x); assert.equal((await dismiss(x.d, id, { reason: 'Secret reason text' })).status, 200);
  const au = (await env.pool.query("SELECT username, detail FROM audit_log WHERE action = 'rule_fire.dismiss' ORDER BY id DESC LIMIT 1")).rows[0];
  assert.equal(au.username, 'doctor1'); assert.deepEqual(Object.keys(au.detail).sort(), ['caseId', 'fireId', 'reasonLength']); assert.ok(!JSON.stringify(au.detail).includes('Secret'));
});
test('7. UPDATE, DELETE and TRUNCATE are refused; emr_app holds SELECT and INSERT only', async () => {
  const x = await fixture('approve'), id = await fire(x); await dismiss(x.d, id, { reason: 'x' });
  await assert.rejects(env.pool.query("UPDATE rule_dismissals SET reason = 'y'")); await assert.rejects(env.pool.query('DELETE FROM rule_dismissals')); await assert.rejects(env.pool.query('TRUNCATE rule_dismissals'));
  const g = (await env.pool.query("SELECT privilege_type FROM information_schema.role_table_grants WHERE table_name = 'rule_dismissals' AND grantee = 'emr_app'")).rows.map(r => r.privilege_type).sort(); assert.deepEqual(g, ['INSERT', 'SELECT']);
});
test('8. a new run after a dismissal logs a new prompt that is not dismissed', async () => {
  const x = await fixture('approve'), id = await fire(x); await dismiss(x.d, id, { reason: 'x' });
  const id2 = await fire(x); assert.notEqual(String(id2), String(id));
  const l = (await list(x.d, x.caseId)).body.ruleFires; assert.equal(l.find(r => String(r.id) === String(id2)).dismissed, null);
});
