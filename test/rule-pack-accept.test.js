'use strict';
// Task D19b: accept ONE staged rule pack as an inert draft row in rule_packs. Route matrix and audit cases are in safety-routes.test.js; the table classification is in safety-data.test.js.
// The fixture is a small hand-written synthetic pack (it passes all eight layers of the vendored CCIS validator), checksummed with the vendored CCIS code. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client } = require('./helpers');

let env, C;
test.before(async () => { env = await setup(); C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); });
test.after(async () => { await env.close(); });

const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const count = async t => Number((await env.pool.query(`SELECT count(*) n FROM ${t}`)).rows[0].n);
const sum = doc => C.checksumOf(C.canonicalize(doc).text);
const art = doc => ({ checksum: sum(doc), document: doc });
const clone = x => JSON.parse(JSON.stringify(x));
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const T = (id, expect, enables) => ({ id, rule: 'gapRule', fixture: 'gap-' + id, synthetic: true, enables: enables.map(parameter => ({ parameter, testOnly: true })), expect });
const PATHWAY = { manifest: man('t.pathway', 'pathway', 'Synthetic pathway') };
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
const pack = (id, f) => { const d = clone(PACK); d.manifest.id = id; if (f) f(d); return d; };
const bundle = (...docs) => ({ format: 'ccis-package-bundle/1', artefacts: docs.map(art) });
const stage = (c, b) => c.post('/api/import/rule-packs', b);
const accept = (c, id, rowVersion = 1, extra = {}) => c.post(`/api/import/rule-pack-proposals/${id}/accept`, { rowVersion, ...extra });
const staged = async (d, ...docs) => { const r = await stage(d, bundle(PATHWAY, ...docs)); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.import.proposals; };
const OTHER = { manifest: man('t.other', 'pathway', 'Another synthetic pathway') };

test('1. accept a ready proposal: an inert draft row, creator is the session user, source columns kept, proposal accepted', async () => {
  const d = await as('doctor1'), [p] = await staged(d, pack('t.acc1'));
  const r = await accept(d, p.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const row = (await env.pool.query('SELECT rp.*, u.username FROM rule_packs rp JOIN users u ON u.id = rp.created_by WHERE rp.id = $1', [r.body.rulePackId])).rows[0];
  assert.equal(row.username, 'doctor1'); assert.equal(row.slug, 't-acc1'); assert.equal(row.class, 'data-quality');
  assert.equal(row.source_artefact_id, 't.acc1'); assert.equal(row.source_version, '0.1.0'); assert.equal(row.source_checksum, p.body.source.checksum);
  assert.equal(row.pack.parameters[0].enabledByDefault, false);
  const pr = (await env.pool.query('SELECT status, accepted_ref, row_version FROM rule_pack_proposals WHERE id = $1', [p.id])).rows[0];
  assert.deepEqual([pr.status, pr.accepted_ref, pr.row_version], ['accepted', row.id, 2]);
  const au = (await env.pool.query(`SELECT username, role, detail FROM audit_log WHERE action = 'import.rule_pack_accept' ORDER BY id DESC LIMIT 1`)).rows[0];
  assert.equal(au.username, 'doctor1'); assert.equal(au.role, 'doctor');
  assert.deepEqual(Object.keys(au.detail).sort(), ['proposalId', 'rulePackId', 'slug', 'sourceChecksum']); assert.ok(!JSON.stringify(au).includes('Synthetic data-quality pack'), 'no title in audit');
});

test('2. a proposal with blockers (clinical-prompt class) is not ready: 409 and no row', async () => {
  const d = await as('doctor1'), before = await count('rule_packs');
  const [p] = await staged(d, pack('t.acc2', x => { x.class = 'clinical-prompt'; x.governance = { owner: 'Owner Two' }; }));
  assert.equal(p.ready, false);
  const r = await accept(d, p.id);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'not_ready'); assert.equal(await count('rule_packs'), before);
});

test('3. a stale rowVersion, a repeat and a rejected proposal are all 409', async () => {
  const d = await as('doctor1'), [a] = await staged(d, pack('t.acc3a')), [b] = await staged(d, pack('t.acc3b'));
  const stale = await accept(d, a.id, 5);
  assert.equal(stale.status, 409); assert.equal(stale.body.error, 'version_conflict'); assert.equal(stale.body.currentRowVersion, 1);
  assert.equal((await accept(d, a.id)).status, 200);
  const again = await accept(d, a.id, 2);
  assert.equal(again.status, 409); assert.equal(again.body.error, 'proposal_final');
  assert.equal((await d.post(`/api/import/rule-pack-proposals/${b.id}/reject`, { reason: 'Not wanted', rowVersion: 1 })).status, 200);
  assert.equal((await accept(d, b.id, 2)).body.error, 'proposal_final');
});

test('4. the same pack in a second bundle: already_imported, no second row', async () => {
  const d = await as('doctor1'), doc = pack('t.acc4');
  const [a] = await staged(d, doc);
  assert.equal((await accept(d, a.id)).status, 200);
  const second = await stage(d, bundle(PATHWAY, OTHER, doc));
  assert.equal(second.status, 201);
  const n = await count('rule_packs'), r = await accept(d, second.body.import.proposals[0].id);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'already_imported'); assert.equal(await count('rule_packs'), n);
});

test('5. a new version of the same artefact id: slug_taken, no second row', async () => {
  const d = await as('doctor1');
  const [a] = await staged(d, pack('t.acc5'));
  assert.equal((await accept(d, a.id)).status, 200);
  const [b] = await staged(d, pack('t.acc5', x => { x.manifest.version = '0.2.0'; }));
  const n = await count('rule_packs'), r = await accept(d, b.id);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'slug_taken'); assert.equal(await count('rule_packs'), n);
});

test('6. a tampered stored body is re-checked: 422, no row, nothing accepted', async () => {
  const d = await as('doctor1'), [p] = await staged(d, pack('t.acc6')), n = await count('rule_packs');
  const k = await env.pool.connect();
  try {
    await k.query('SET session_replication_role = replica');   // the owner switches the guard triggers off to simulate a tampered row
    await k.query(`UPDATE rule_pack_proposals SET body = jsonb_set(body, '{pack,sourceNote}', '"Changed after staging."') WHERE id = $1`, [p.id]);
    await k.query('SET session_replication_role = origin');
  } finally { k.release(); }
  const r = await accept(d, p.id);
  assert.equal(r.status, 422); assert.equal(r.body.error, 'invalid_rule_pack'); assert.equal(await count('rule_packs'), n);
  assert.equal((await env.pool.query('SELECT status FROM rule_pack_proposals WHERE id = $1', [p.id])).rows[0].status, 'staged');
  const a = (await env.pool.query(`SELECT detail FROM audit_log WHERE action = 'import.rule_pack_accept_refused' ORDER BY id DESC LIMIT 1`)).rows[0];
  assert.ok(a && !JSON.stringify(a).includes('Synthetic data-quality pack'), 'the audit row names no title');
});

test('7. a nurse is 403, signed out is 401, a body naming a user is 400', async () => {
  const d = await as('doctor1'), [p] = await staged(d, pack('t.acc7')), n = await count('rule_packs');
  assert.equal((await accept(await as('nurse1'), p.id)).status, 403);
  assert.equal((await accept(client(env.base), p.id)).status, 401);
  assert.equal((await accept(d, p.id, 1, { created_by: 1 })).status, 400);
  assert.equal(await count('rule_packs'), n);
});

test('8. database: rule_packs cannot be updated, deleted or truncated; emr_app has SELECT and INSERT only', async () => {
  const d = await as('doctor1'), [p] = await staged(d, pack('t.acc8'));
  assert.equal((await accept(d, p.id)).status, 200);
  for (const sql of ["UPDATE rule_packs SET title = 'x'", 'DELETE FROM rule_packs', 'TRUNCATE rule_packs'])
    await assert.rejects(env.pool.query(sql), sql);   // refused for the owner too
  const priv = async x => (await env.pool.query(`SELECT has_table_privilege('emr_app', 'rule_packs', $1) AS ok`, [x])).rows[0].ok;
  assert.equal(await priv('SELECT'), true); assert.equal(await priv('INSERT'), true);
  for (const x of ['UPDATE', 'DELETE', 'TRUNCATE']) assert.equal(await priv(x), false, x);
});
