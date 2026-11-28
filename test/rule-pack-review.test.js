'use strict';
// Task D19e: approve or reject a rule pack pin; two read routes. Route matrix and audit cases are in safety-routes.test.js; the table list is in safety-data.test.js.
// Fixtures are small synthetic packages (sets and a pathway imported through the real routes, as in package-pathway-accept.test.js) and a synthetic rule pack.
// Fixtures as in rule-pack-pin.test.js (sets and a pathway imported through the real routes, a synthetic rule pack). Prototype. Synthetic data only. Not for clinical use.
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
const inf = (c, id, d, reason = 'Reviewed the pin.') => c.post(`/api/rule-pack-pins/${id}/${d}`, { reason });
const uid = async name => (await env.pool.query('SELECT id FROM users WHERE username = $1', [name])).rows[0].id;
const audits = async action => (await env.pool.query('SELECT username, detail FROM audit_log WHERE action = $1 ORDER BY id DESC LIMIT 1', [action])).rows[0];
async function pinned(tag) { const d = await as('doctor1'), p = await pathway(d, tag), pack = await rulePack(d, tag); const r = await pin(d, pack, p.versionId); assert.equal(r.status, 200, JSON.stringify(r.body)); return { d, pack, pv: p.versionId, pinId: r.body.pinId }; }
const rows = async t => Number((await env.pool.query(`SELECT count(*) n FROM ${t}`)).rows[0].n);

test('1. approve: the reviewer is the session user; the read shows approved; the audit has ids and a length, not the reason', async () => {
  const x = await pinned('rv1'), r = await inf(R.inf1, x.pinId, 'approve', 'Secret reason text');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = (await env.pool.query('SELECT rv.*, u.username FROM rule_pack_pin_reviews rv JOIN users u ON u.id = rv.reviewer_id WHERE rv.id = $1', [r.body.reviewId])).rows[0];
  assert.equal(row.username, 'informatician1'); assert.equal(row.decision, 'approve'); assert.equal(row.pin_id, x.pinId);
  const g = await R.inf1.get(`/api/rule-packs/${x.pack}`); assert.equal(g.status, 200); assert.equal(g.body.pins[0].state, 'approved'); assert.equal(g.body.pins[0].reviewer, 'informatician1');
  const au = await audits('rule_pack_pin.approve'); assert.equal(au.username, 'informatician1'); assert.deepEqual(Object.keys(au.detail).sort(), ['pinId', 'reasonLength', 'reviewId']); assert.ok(!JSON.stringify(au.detail).includes('Secret'));
});

test('2. reject: the read shows rejected with the reason; the audit has no reason text', async () => {
  const x = await pinned('rv2'), r = await inf(R.inf1, x.pinId, 'reject', 'Secret reject text');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const g = await R.inf2.get(`/api/rule-packs/${x.pack}`); assert.equal(g.body.pins[0].state, 'rejected'); assert.equal(g.body.pins[0].reason, 'Secret reject text');
  const au = await audits('rule_pack_pin.reject'); assert.ok(!JSON.stringify(au.detail).includes('Secret'));
});

test('3. a second decision on the same pin, by anyone, is already_decided; a reject stays final', async () => {
  const x = await pinned('rv3'); assert.equal((await inf(R.inf1, x.pinId, 'reject')).status, 200);
  for (const [c, d] of [[R.inf1, 'approve'], [R.inf2, 'approve']]) { const r = await inf(c, x.pinId, d); assert.equal(r.status, 409); assert.equal(r.body.error, 'already_decided'); }
  assert.equal(await rows('rule_pack_pin_reviews') > 0, true); assert.equal((await env.pool.query('SELECT count(*) n FROM rule_pack_pin_reviews WHERE pin_id = $1', [x.pinId])).rows[0].n, '1');
});

test('4. the pinner and the pack accepter are refused: own_pin and own_accept, no row', async () => {
  const d = await as('doctor1'), p = await pathway(d, 'rv4'), pack = await rulePack(d, 'rv4'), i1 = await uid('informatician1'), i2 = await uid('informatician2'), doc = await uid('doctor1');
  const pinRow = (await env.pool.query('INSERT INTO rule_pack_pins(rule_pack_id, pathway_version_id, concepts, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [pack, p.versionId, '[]', i1])).rows[0].id;
  const own = await inf(R.inf1, pinRow, 'approve'); assert.equal(own.status, 409); assert.equal(own.body.error, 'own_pin');
  const pack2 = (await env.pool.query(`INSERT INTO rule_packs(slug, title, class, pack, source_artefact_id, source_version, source_checksum, created_by) VALUES ('rv4-own','Own','data-quality','{}','rv4.own','0.1.0',repeat('a',64),$1) RETURNING id`, [i2])).rows[0].id;
  const pin2 = (await env.pool.query('INSERT INTO rule_pack_pins(rule_pack_id, pathway_version_id, concepts, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [pack2, p.versionId, '[]', doc])).rows[0].id;
  const acc = await inf(R.inf2, pin2, 'approve'); assert.equal(acc.status, 409); assert.equal(acc.body.error, 'own_accept');
  assert.equal(await rows('rule_pack_pin_reviews') >= 0, true); assert.equal((await env.pool.query('SELECT count(*) n FROM rule_pack_pin_reviews WHERE pin_id = ANY($1)', [[pinRow, pin2]])).rows[0].n, '0');
  assert.ok(await audits('rule_pack_pin.review_refused'));
});

test('5. doctor and nurse 403; signed out 401; unknown pin 404; an extra field 400; an empty or over-long reason 400', async () => {
  const x = await pinned('rv5'), nurse = await as('nurse1'), out = client(env.base), before = await rows('rule_pack_pin_reviews');
  assert.equal((await inf(x.d, x.pinId, 'approve')).status, 403); assert.equal((await inf(nurse, x.pinId, 'reject')).status, 403); assert.equal((await inf(out, x.pinId, 'approve')).status, 401);
  assert.equal((await inf(R.inf1, 999999, 'approve')).status, 404);
  assert.equal((await R.inf1.post(`/api/rule-pack-pins/${x.pinId}/approve`, { reason: 'ok', reviewer: 'mallory' })).status, 400);
  assert.equal((await inf(R.inf1, x.pinId, 'approve', '   ')).status, 400); assert.equal((await inf(R.inf1, x.pinId, 'approve', 'x'.repeat(1001))).status, 400);
  assert.equal(await rows('rule_pack_pin_reviews'), before);
});

test('6. the list has counts and no pack body; read-one has the body and the pin states', async () => {
  const x = await pinned('rv6'); await inf(R.inf1, x.pinId, 'approve');
  const l = await R.inf2.get('/api/rule-packs'); assert.equal(l.status, 200);
  const e = l.body.rulePacks.find(r => r.id === x.pack); assert.equal(e.pin_count, 1); assert.equal(e.approved_count, 1); assert.ok(!('pack' in e));
  const g = await R.inf2.get(`/api/rule-packs/${x.pack}`); assert.equal(g.body.rulePack.pack.class, 'data-quality'); assert.equal(g.body.pins.length, 1);
  assert.equal((await R.inf2.get('/api/rule-packs/999999')).status, 404); assert.equal((await client(env.base).get('/api/rule-packs')).status, 401);
  assert.equal((await audits('rule_packs.view')).username, 'informatician2');
});

test('7. a pin with no decision reads pinned, never approved', async () => {
  const x = await pinned('rv7'), g = await x.d.get(`/api/rule-packs/${x.pack}`);
  assert.equal(g.status, 200); assert.equal(g.body.pins[0].state, 'pinned'); assert.equal(g.body.pins[0].reviewer, null);
  const l = await x.d.get('/api/rule-packs'); assert.equal(l.body.rulePacks.find(r => r.id === x.pack).approved_count, 0);
});

test('8. database: no UPDATE, DELETE or TRUNCATE; emr_app has SELECT and INSERT only; the trigger refuses a non-informatician', async () => {
  const x = await pinned('rv8'); assert.equal((await inf(R.inf1, x.pinId, 'approve')).status, 200);
  for (const sql of ["UPDATE rule_pack_pin_reviews SET decision = 'reject'", 'DELETE FROM rule_pack_pin_reviews', 'TRUNCATE rule_pack_pin_reviews']) await assert.rejects(env.pool.query(sql), sql);
  const priv = async p => (await env.pool.query(`SELECT has_table_privilege('emr_app', 'rule_pack_pin_reviews', $1) AS ok`, [p])).rows[0].ok;
  assert.equal(await priv('SELECT'), true); assert.equal(await priv('INSERT'), true); assert.equal(await priv('UPDATE'), false); assert.equal(await priv('DELETE'), false);
  const y = await pinned('rv9');
  await assert.rejects(env.pool.query(`INSERT INTO rule_pack_pin_reviews(pin_id, reviewer_id, decision, reason) VALUES ($1,$2,'approve','x')`, [y.pinId, await uid('admin1')]), /only an informatician/);
});
