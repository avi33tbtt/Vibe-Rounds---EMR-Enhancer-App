'use strict';
// Task D21: rule_fires log and GET /api/cases/:id/rule-fires (written by POST /api/cases/:id/rule-run, D20b). Needs PostgreSQL (TEST_DATABASE_URL, a scratch database). Prototype. Synthetic data only. Not for clinical use.
// Fixtures as in rule-pack-review.test.js: a package pathway and a synthetic data-quality pack, pinned and reviewed through the real routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client, reviewers } = require('./helpers');
const { x } = { x: 0 };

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
const list = (c, id, qs = '') => c.get(`/api/cases/${id}/rule-fires${qs}`);
const rows = async caseId => (await env.pool.query('SELECT * FROM rule_fires WHERE case_id = $1 ORDER BY id', [caseId])).rows;

test('1. a prompt writes one row with refs, version, checksum and the run hash; there is no text column', async () => {
  const x = await fixture('approve'), r = await run(x.d, x.caseId); assert.equal(r.status, 200, JSON.stringify(r.body));
  const p = r.body.ran[0].prompts; assert.ok(p.length >= 1, JSON.stringify(r.body.ran[0])); const f = await rows(x.caseId);
  assert.equal(f.length, p.length); assert.equal(f[0].run_sha256, r.body.envelopeSha256); assert.equal(f[0].rule_pack_id, x.packId); assert.match(f[0].pack_checksum, /^sha256:[0-9a-f]{64}$/); assert.ok(Array.isArray(f[0].record_refs));
  const cols = (await env.pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'rule_fires'")).rows.map(c => c.column_name).sort();
  assert.deepEqual(cols, ['case_id', 'fired_at', 'fired_by', 'id', 'pack_checksum', 'pack_version', 'record_refs', 'rule_id', 'rule_pack_id', 'run_sha256']);
});
test('2. a run with no approved pin writes no row', async () => { const x = await fixture(null); assert.equal((await run(x.d, x.caseId)).status, 200); assert.equal((await rows(x.caseId)).length, 0); });
test('3. two runs write two sets of rows; nothing is replaced', async () => {
  const x = await fixture('approve'); await run(x.d, x.caseId); const one = (await rows(x.caseId)).length; await run(x.d, x.caseId);
  const f = await rows(x.caseId); assert.equal(f.length, one * 2); assert.equal(new Set(f.map(r => String(r.id))).size, f.length);
});
test('4. UPDATE, DELETE and TRUNCATE are refused, even for the owner', async () => {
  const x = await fixture('approve'); await run(x.d, x.caseId);
  await assert.rejects(env.pool.query("UPDATE rule_fires SET rule_id = 'x'")); await assert.rejects(env.pool.query('DELETE FROM rule_fires')); await assert.rejects(env.pool.query('TRUNCATE rule_fires'));
});
test('5. emr_app holds no UPDATE, DELETE or TRUNCATE grant; a bad record ref is refused', async () => {
  const g = (await env.pool.query("SELECT privilege_type FROM information_schema.role_table_grants WHERE table_name = 'rule_fires' AND grantee = 'emr_app'")).rows.map(r => r.privilege_type).sort();
  assert.deepEqual(g, ['INSERT', 'SELECT']);
  const x = await fixture('approve'), u = (await env.pool.query("SELECT id FROM users LIMIT 1")).rows[0].id;
  await assert.rejects(env.pool.query("INSERT INTO rule_fires(case_id, rule_pack_id, rule_id, pack_version, pack_checksum, record_refs, run_sha256, fired_by) VALUES ($1,$2,'r','1','sha256:' || repeat('a',64),'[\"Free text here\"]',repeat('b',64),$3)", [x.caseId, x.packId, u]));
});
test('6. the list is newest first, shows the session user, and is audited by count', async () => {
  const x = await fixture('approve'); await run(x.d, x.caseId); await run(x.d, x.caseId);
  const r = await list(x.d, x.caseId); assert.equal(r.status, 200); const l = r.body.ruleFires; assert.ok(l.length >= 2); assert.ok(Number(l[0].id) > Number(l[1].id)); assert.equal(l[0].firedBy, 'doctor1');
  assert.deepEqual(Object.keys(l[0]).sort(), ['dismissed', 'firedAt', 'firedBy', 'id', 'packChecksum', 'packId', 'packVersion', 'recordRefs', 'ruleId', 'runSha256']);
  const au = (await env.pool.query("SELECT detail FROM audit_log WHERE action = 'rule_fires.view' ORDER BY id DESC LIMIT 1")).rows[0]; assert.deepEqual(Object.keys(au.detail), ['count']);
});
test('7. a nurse is refused, an unknown case is 404, a query parameter is 400', async () => {
  const x = await fixture('approve'), n = await as('nurse1');
  assert.equal((await list(n, x.caseId)).status, 403); assert.equal((await list(x.d, 999999)).status, 404); assert.equal((await list(x.d, x.caseId, '?limit=1')).status, 400);
});
test('8. a failing insert rolls the audit row back and the route fails', async () => {
  const x = await fixture('approve'), before = (await env.pool.query("SELECT count(*)::int n FROM audit_log WHERE action = 'rule.run'")).rows[0].n;
  await env.pool.query("ALTER TABLE rule_fires DISABLE TRIGGER rule_fires_refs_guard; ALTER TABLE rule_fires ADD CONSTRAINT rf_fail CHECK (false) NOT VALID");
  try { const r = await run(x.d, x.caseId); assert.equal(r.status, 500); } finally { await env.pool.query("ALTER TABLE rule_fires DROP CONSTRAINT rf_fail; ALTER TABLE rule_fires ENABLE TRIGGER rule_fires_refs_guard"); }
  assert.equal((await env.pool.query("SELECT count(*)::int n FROM audit_log WHERE action = 'rule.run'")).rows[0].n, before); assert.equal((await rows(x.caseId)).length, 0);
});
