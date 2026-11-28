'use strict';
// Task D19a: rule pack staging on the server (stage, list, read, reject). Route matrix and audit cases are in safety-routes.test.js; the table classification is in safety-data.test.js.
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

test('1. stage: a doctor can; the stager is the session user; the raw bundle is stored nowhere', async () => {
  const d = await as('doctor1');
  const r = await stage(d, bundle(PATHWAY, pack('t.pack1')));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const imp = r.body.import;
  assert.equal(imp.staged_by, 'doctor1'); assert.match(imp.bundle_hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(imp.summary, { artefacts: 2, verified: 2, packs: 1, ready: 1, ignored: 1, blockers: 0 });
  assert.equal(imp.proposals.length, 1);
  const p = imp.proposals[0];
  assert.equal(p.slug, 't-pack1'); assert.equal(p.ready, true); assert.equal(p.status, 'staged'); assert.equal(p.row_version, 1);
  assert.match(p.body.source.checksum, /^[0-9a-f]{64}$/); assert.equal(p.body.pack.class, 'data-quality');
  assert.equal(await count('rule_pack_imports'), 1); assert.equal(await count('rule_pack_proposals'), 1);
  const dump = JSON.stringify((await env.pool.query('SELECT * FROM rule_pack_imports')).rows);
  assert.ok(!dump.includes('ccis-package-bundle') && !dump.includes('"artefacts":['), 'the raw bundle is not stored');
});

test('2. the same bundle again gives 409 with the first id', async () => {
  const d = await as('doctor1'), b = bundle(PATHWAY, pack('t.pack2'));
  const first = await stage(d, b), again = await stage(d, b);
  assert.equal(first.status, 201); assert.equal(again.status, 409); assert.equal(again.body.error, 'already_staged'); assert.equal(again.body.importId, first.body.import.id);
});

test('3. a pack with a blocker is staged with ready false and the blocker visible', async () => {
  const d = await as('doctor1');
  const r = await stage(d, bundle(PATHWAY, pack('t.pack3', x => { x.class = 'clinical-prompt'; x.governance = { owner: 'Owner Three' }; })));
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const p = r.body.import.proposals[0];
  assert.equal(p.ready, false); assert.ok(p.blockers.some(b => b.code === 'class-not-allowed'));
  assert.ok(r.body.import.blockers.length >= 1);
});

test('4. a bundle with no rule pack, or in the wrong format, is refused with an audit row and no import row', async () => {
  const d = await as('doctor1'), before = await count('rule_pack_imports');
  const none = await stage(d, bundle(PATHWAY));
  assert.equal(none.status, 400); assert.equal(none.body.error, 'invalid_package');
  assert.equal((await stage(d, { format: 'nope' })).status, 400);
  assert.equal(await count('rule_pack_imports'), before);
  const n = Number((await env.pool.query(`SELECT count(*) n FROM audit_log WHERE action = 'import.rule_pack_refused'`)).rows[0].n);
  assert.ok(n >= 2);
});

test('5. list returns counts without the pack body; read returns it; the audit holds no text', async () => {
  const d = await as('doctor1');
  const list = await d.get('/api/import/rule-packs');
  assert.equal(list.status, 200); assert.ok(list.body.imports.length >= 3);
  assert.equal(list.body.imports[0].staged_by.length > 0, true); assert.ok('staged_count' in list.body.imports[0]);
  assert.ok(!JSON.stringify(list.body).includes('"pack"'), 'the list does not carry pack bodies');
  const id = list.body.imports[list.body.imports.length - 1].id;
  const one = await d.get('/api/import/rule-packs/' + id);
  assert.equal(one.status, 200); assert.ok(one.body.import.proposals[0].body.pack);
  assert.equal((await d.get('/api/import/rule-packs/99999')).status, 404); assert.equal((await d.get('/api/import/rule-packs/abc')).status, 404);
  const aud = JSON.stringify((await env.pool.query(`SELECT detail FROM audit_log WHERE action LIKE 'import.rule_pack%'`)).rows);
  assert.ok(!aud.includes('Synthetic data-quality pack') && !aud.includes('Synthetic demo content') && !aud.includes('further apart'));
});

test('6. reject needs a reason and the current rowVersion; stale and repeat are 409; unknown fields are refused', async () => {
  const d = await as('doctor1');
  const p = (await stage(d, bundle(PATHWAY, pack('t.pack6')))).body.import.proposals[0], url = `/api/import/rule-pack-proposals/${p.id}/reject`;
  assert.equal((await d.post(url, { rowVersion: 1 })).status, 400);
  assert.equal((await d.post(url, { reason: 'x' })).status, 400);
  assert.equal((await d.post(url, { reason: 'x', rowVersion: 1, status: 'accepted' })).status, 400);
  assert.equal((await d.post(url, { reason: 'x', rowVersion: 5 })).status, 409);
  const ok = await d.post(url, { reason: '  Not needed here  ', rowVersion: 1 });
  assert.equal(ok.status, 200); assert.equal(ok.body.proposal.status, 'rejected'); assert.equal(ok.body.proposal.rejected_by, 'doctor1'); assert.equal(ok.body.proposal.reject_reason, 'Not needed here'); assert.equal(ok.body.proposal.row_version, 2);
  assert.equal((await d.post(url, { reason: 'again', rowVersion: 2 })).body.error, 'proposal_final');
  const aud = JSON.stringify((await env.pool.query(`SELECT detail FROM audit_log WHERE action = 'import.rule_pack_proposal_reject' ORDER BY id DESC LIMIT 1`)).rows[0].detail);
  assert.ok(!aud.includes('Not needed here') && aud.includes('"length"'), 'the audit holds the length of the reason, never the reason');
  assert.equal((await d.post('/api/import/rule-pack-proposals/99999/reject', { reason: 'x', rowVersion: 1 })).status, 404);
});

test('7. permissions: nurse, viewer, informatician and signed-out callers cannot use any of the four routes', async () => {
  const before = await count('rule_pack_imports');
  for (const u of ['nurse1', 'viewer1', 'informatician1']) {
    const c = await as(u);
    for (const [m, p] of [['post', '/api/import/rule-packs'], ['get', '/api/import/rule-packs'], ['get', '/api/import/rule-packs/1'], ['post', '/api/import/rule-pack-proposals/1/reject']]) {
      const r = await c[m](p, ...(m === 'post' ? [{}] : [])); assert.equal(r.status, 403, `${u} ${m} ${p}`); assert.equal(r.body.perm, 'import:write');
    }
  }
  const anon = client(env.base);
  assert.equal((await stage(anon, bundle(PATHWAY, pack('t.pack7')))).status, 401);
  assert.equal(await count('rule_pack_imports'), before);
});

test('8. database: emr_app has no DELETE or TRUNCATE; staged content cannot change; a rejected row is final', async () => {
  for (const t of ['rule_pack_imports', 'rule_pack_proposals']) for (const priv of ['DELETE', 'TRUNCATE'])
    assert.equal((await env.pool.query(`SELECT has_table_privilege('emr_app', $1, $2) ok`, [t, priv])).rows[0].ok, false, `${priv} on ${t}`);
  await assert.rejects(env.pool.query(`DELETE FROM rule_pack_proposals`), /cannot|not allowed|forbid|never/i);
  await assert.rejects(env.pool.query(`TRUNCATE rule_pack_proposals`), /./);
  await assert.rejects(env.pool.query(`UPDATE rule_pack_imports SET summary = '{}'::jsonb`), /./);
  const { id } = (await env.pool.query(`SELECT id FROM rule_pack_proposals WHERE status = 'staged' LIMIT 1`)).rows[0];
  await assert.rejects(env.appPool.query(`UPDATE rule_pack_proposals SET body = '{}'::jsonb WHERE id = $1`, [id]), /permission denied/);
  await assert.rejects(env.pool.query(`UPDATE rule_pack_proposals SET body = '{}'::jsonb WHERE id = $1`, [id]), /what was staged cannot be changed/);
  await assert.rejects(env.pool.query(`UPDATE rule_pack_proposals SET ready = NOT ready WHERE id = $1`, [id]), /./);
  const rej = (await env.pool.query(`SELECT id FROM rule_pack_proposals WHERE status = 'rejected' LIMIT 1`)).rows[0].id;
  await assert.rejects(env.pool.query(`UPDATE rule_pack_proposals SET status = 'staged', row_version = row_version + 1 WHERE id = $1`, [rej]), /./);
});
