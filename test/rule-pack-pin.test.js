'use strict';
// Task D19d: pin an accepted rule pack to a published pathway version. Route matrix and audit cases are in safety-routes.test.js; the table list is in safety-data.test.js.
// Fixtures are small synthetic packages (sets and a pathway imported through the real routes, as in package-pathway-accept.test.js) and a synthetic rule pack.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client, reviewers } = require('./helpers');
const { checkPin } = require('../rule-pack-pin-check');

let env, C, R;
test.before(async () => { env = await setup(); C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); R = await reviewers(env.base); });
test.after(async () => { await env.close(); });

const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const sum = doc => C.checksumOf(C.canonicalize(doc).text);
const art = doc => ({ checksum: sum(doc), document: doc });
const clone = x => JSON.parse(JSON.stringify(x));
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }, { key: 'note-text', display: 'Note' }] };
const el = (id, name, concept, fid) => ({ manifest: man(id, 'contextual-element', name), intent: { purpose: 'Record information.' }, provenance: { origin: 'x', basis: 'Synthetic basis.' },
  fields: [{ key: 'f', label: 'Field', type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc(concept), 'x-emrFieldId': fid }] });
const pw = (id, name, ...ids) => ({ manifest: man(id, 'pathway', name), scope: 'Scope.', elements: ids.map(i => ({ id: i, type: 'contextual-element', range: '0.1.0' })), stages: [],
  entryForm: { sections: [{ id: 'main', label: 'Main', items: ids.map(i => ({ kind: 'element', element: i })) }] }, contexts: [{ id: 'ctx', label: 'Context', elements: ids }] });
const T = (id, expect, enables) => ({ id, rule: 'gapRule', fixture: 'gap-' + id, synthetic: true, enables: enables.map(parameter => ({ parameter, testOnly: true })), expect });
const PACK = {
  manifest: man('t.dq-pack', 'rule-pack', 'Synthetic data-quality pack'), class: 'data-quality',
  scope: { pathways: [{ id: 't.pathway', type: 'pathway', version: '0.1.0' }] },
  inputs: [{ id: 'recA', concept: 'pulse-rate', read: 'latest' }, { id: 'recB', concept: 'pulse-rate', read: 'latest' }],
  parameters: [{ id: 'gap', label: 'Longest gap between records', kind: 'interval', units: ['d'], enabledByDefault: false, suppliedBy: 'Local clinician' }],
  rules: [{ id: 'gapRule', kind: 'stale', severity: 'info', message: { template: 'The {concept} records are further apart than {parameter}.' },
    when: { op: 'gt', args: [{ op: 'time-diff', args: [{ ref: 'input', id: 'recA' }, { ref: 'input', id: 'recB' }] }, { ref: 'parameter', id: 'gap' }] } }],
  tests: [T('fires', 'fires', ['gap']), T('quiet', 'does-not-fire', ['gap']), T('off', 'not-evaluated', []), T('na', 'not-evaluated', ['gap'])],
  provenance: { origin: 'Synthetic', basis: 'Synthetic basis for tests.' }, sourceNote: 'Synthetic demo content.',
};
const count = async t => Number((await env.pool.query(`SELECT count(*) n FROM ${t}`)).rows[0].n);
async function publishSet(d, setId) {
  assert.equal((await d.post(`/api/element-sets/${setId}/versions/1/submit`, {})).status, 200);
  for (const inf of [R.inf1, R.inf2]) { const a = await inf.post(`/api/element-sets/${setId}/versions/1/approve`, { reason: 'Test approval' }); if (a.body.status === 'reviewed') break; }
  const r = await (await as('admin1')).post(`/api/element-sets/${setId}/versions/1/publish`, {}); assert.equal(r.status, 200, JSON.stringify(r.body));
}
// a pathway package of two elements (concepts pulse-rate and note-text): sets published, pathway accepted, optionally published; returns { tag, versionId }
async function pathway(d, tag, publish = true) {
  const a = el(tag + '.a', 'Alpha', 'pulse-rate', 'hr_bpm'), b = el(tag + '.b', 'Beta', 'note-text', 'note_x');
  const st = await d.post('/api/import/packages', { format: 'ccis-package-bundle/1', artefacts: [TERMS, b, a, pw(tag + '.path', 'Pin test path', tag + '.a', tag + '.b')].map(art) });
  assert.equal(st.status, 201, JSON.stringify(st.body));
  for (const s of st.body.import.proposals.filter(p => p.kind === 'set')) { const r = await d.post(`/api/import/package-proposals/${s.id}/accept`, { rowVersion: 1 }); assert.equal(r.status, 200, JSON.stringify(r.body)); await publishSet(d, r.body.setId); }
  const r = await d.post(`/api/import/package-proposals/${st.body.import.proposals.find(p => p.kind === 'pathway').id}/accept-pathway`, { rowVersion: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  if (publish) assert.equal((await (await as('admin1')).post(`/api/pathways/${r.body.pathwayId}/versions/1/publish`, {})).status, 200);
  return { tag, versionId: r.body.versionId };
}
// an accepted rule pack whose scope names `<tag>.path`; `f` may change the pack
async function rulePack(d, tag, f) {
  const doc = clone(PACK); doc.manifest.id = tag + '.rp'; doc.scope.pathways[0].id = tag + '.path'; if (f) f(doc);
  const st = await d.post('/api/import/rule-packs', { format: 'ccis-package-bundle/1', artefacts: [{ manifest: man(doc.scope.pathways[0].id, 'pathway', 'Stub') }, doc].map(art) });
  assert.equal(st.status, 201, JSON.stringify(st.body));
  const r = await d.post(`/api/import/rule-pack-proposals/${st.body.import.proposals[0].id}/accept`, { rowVersion: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.rulePackId;
}
const pin = (c, packId, pathwayVersionId, extra = {}) => c.post(`/api/rule-packs/${packId}/pins`, { pathwayVersionId, ...extra });

test('1. pin: the row keeps the sorted checked concepts; the creator is the session user; the audit holds ids and a count', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'pn1'), id = await rulePack(d, 'pn1');
  const r = await pin(d, id, p.versionId);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = (await env.pool.query('SELECT rp.*, u.username FROM rule_pack_pins rp JOIN users u ON u.id = rp.created_by WHERE rp.id = $1', [r.body.pinId])).rows[0];
  assert.equal(row.username, 'doctor1'); assert.deepEqual(row.concepts, ['pulse-rate']); assert.equal(row.rule_pack_id, id); assert.equal(row.pathway_version_id, p.versionId);
  const au = (await env.pool.query(`SELECT username, detail FROM audit_log WHERE action = 'rule_pack.pin' ORDER BY id DESC LIMIT 1`)).rows[0];
  assert.equal(au.username, 'doctor1'); assert.deepEqual(Object.keys(au.detail).sort(), ['concepts', 'pathwayVersionId', 'pinId']); assert.equal(au.detail.concepts, 1);
});

test('2. a scope that names another pathway: scope_mismatch, no row', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'pn2'), id = await rulePack(d, 'pn2', x => { x.scope.pathways[0].id = 'pn2.other'; }), n = await count('rule_pack_pins');
  const r = await pin(d, id, p.versionId);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'scope_mismatch'); assert.equal(await count('rule_pack_pins'), n);
});

test('3. an input concept no member field carries: concept_not_in_pathway, the key is listed, no row', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'pn3'), n = await count('rule_pack_pins');
  const id = await rulePack(d, 'pn3', x => { x.inputs[1].concept = 'unknown-concept'; });
  const r = await pin(d, id, p.versionId);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'concept_not_in_pathway'); assert.deepEqual(r.body.concepts, ['unknown-concept']); assert.equal(await count('rule_pack_pins'), n);
});

test('4. a draft pathway version is not_published; a published pathway made by hand has no_source', async () => {
  const d = await as('doctor1'), draft = await pathway(d, 'pn4', false), id = await rulePack(d, 'pn4'), n = await count('rule_pack_pins');
  assert.equal((await pin(d, id, draft.versionId)).body.error, 'not_published');
  const k = await env.pool.connect(); let hand;
  try {
    await k.query('SET session_replication_role = replica');   // the owner builds a hand-made published pathway without going through the routes
    const u = (await k.query(`SELECT id FROM users WHERE username = 'admin1'`)).rows[0].id;
    const pa = (await k.query(`INSERT INTO pathways(slug, title, created_by) VALUES ('pn4-hand', 'Hand made', $1) RETURNING id`, [u])).rows[0].id;
    hand = (await k.query(`INSERT INTO pathway_versions(pathway_id, version, title, checksum, status, created_by, published_by, published_at) VALUES ($1, 1, 'Hand made', repeat('a', 64), 'published', $2, $2, now()) RETURNING id`, [pa, u])).rows[0].id;
    await k.query('SET session_replication_role = origin');
  } finally { k.release(); }
  assert.equal((await pin(d, id, hand)).body.error, 'no_source'); assert.equal(await count('rule_pack_pins'), n);
});

test('5. the same pin twice: already_pinned, one row', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'pn5'), id = await rulePack(d, 'pn5');
  assert.equal((await pin(d, id, p.versionId)).status, 200);
  const n = await count('rule_pack_pins'), r = await pin(d, id, p.versionId);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'already_pinned'); assert.equal(await count('rule_pack_pins'), n);
});

test('6. unknown ids are 404, an extra field is 400, a nurse is 403, signed out is 401', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'pn6'), id = await rulePack(d, 'pn6'), n = await count('rule_pack_pins');
  assert.equal((await pin(d, 999999, p.versionId)).status, 404); assert.equal((await pin(d, id, 999999)).status, 404);
  assert.equal((await pin(d, id, p.versionId, { created_by: 1 })).status, 400);
  assert.equal((await d.post(`/api/rule-packs/${id}/pins`, {})).status, 400);
  assert.equal((await pin(await as('nurse1'), id, p.versionId)).status, 403);
  assert.equal((await pin(client(env.base), id, p.versionId)).status, 401);
  assert.equal(await count('rule_pack_pins'), n);
});

test('7. pure checkPin: fields without a concept are ignored, at most 20 keys are listed, a non-plain key is never echoed', () => {
  const pack = (concepts, version = '1') => ({ scope: { pathways: [{ id: 'a.path', version }] }, inputs: concepts.map((concept, i) => ({ id: 'i' + i, concept })) });
  const path = { artefactId: 'a.path', version: '1' };
  assert.deepEqual(checkPin({ pack: pack(['b', 'a', 'a']), pathway: path, fieldConcepts: ['a', 'b', null, undefined, 5] }), { ok: true, concepts: ['a', 'b'] });
  assert.equal(checkPin({ pack: pack(['a'], '2'), pathway: path, fieldConcepts: ['a'] }).code, 'scope_mismatch');
  const many = Array.from({ length: 30 }, (_, i) => 'k' + String(i).padStart(2, '0'));
  assert.equal(checkPin({ pack: pack(many), pathway: path, fieldConcepts: [] }).concepts.length, 20);
  const bad = checkPin({ pack: pack(['<script>alert(1)</script>', 'ok-key']), pathway: path, fieldConcepts: ['ok-key'] });
  assert.equal(bad.code, 'concept_not_in_pathway'); assert.deepEqual(bad.concepts, []);
});

test('8. database: rule_pack_pins cannot be updated, deleted or truncated; emr_app has SELECT and INSERT only; an unpublished version is refused by the trigger', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'pn8'), id = await rulePack(d, 'pn8');
  assert.equal((await pin(d, id, p.versionId)).status, 200);
  for (const sql of ["UPDATE rule_pack_pins SET concepts = '[]'", 'DELETE FROM rule_pack_pins', 'TRUNCATE rule_pack_pins']) await assert.rejects(env.pool.query(sql), sql);
  const priv = async x => (await env.pool.query(`SELECT has_table_privilege('emr_app', 'rule_pack_pins', $1) AS ok`, [x])).rows[0].ok;
  assert.equal(await priv('SELECT'), true); assert.equal(await priv('INSERT'), true);
  for (const x of ['UPDATE', 'DELETE', 'TRUNCATE']) assert.equal(await priv(x), false, x);
  const draft = await pathway(d, 'pn8b', false), u = (await env.pool.query(`SELECT id FROM users WHERE username = 'doctor1'`)).rows[0].id;
  await assert.rejects(env.pool.query('INSERT INTO rule_pack_pins(rule_pack_id, pathway_version_id, concepts, created_by) VALUES ($1,$2,$3,$4)', [id, draft.versionId, '[]', u]), /published/);
});
