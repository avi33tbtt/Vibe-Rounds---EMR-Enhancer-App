'use strict';
// Row U1.5c: GET /api/cases/:id/ccis-compat ("Before you run"). Needs PostgreSQL (TEST_DATABASE_URL).
// Cases 1 to 4 and 8 need no CCIS checkout. Cases 5 to 7 need one with market-ecosystem/ and the U1.5b change (CCIS_PATH); skipped, with the reason, without it.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup, client } = require('./helpers');
const { buildChain, BUNDLE_FILE } = require('./studio-chain');
const { compatStudioCcis } = require('../scripts/studio-ccis-compat');
const { caseRef } = require('../envelope');
const { createApp } = require('../app');
const { openCase } = require('../scripts/studio-bundle-run');

const SECRET = 'compat-secret-compat-secret-compat-1234';
const CCIS = process.env.CCIS_PATH, SKIP = CCIS ? false : 'CCIS_PATH is not set (a CCIS checkout with market-ecosystem/)';
const V = '2026-03-10T09:00:00Z', K = '2026-03-01T12:00:00Z';
const FULL = [['core-vitals', 'hr', 78, V], ['core-vitals', 'bp_sys', 128, V], ['core-vitals', 'bp_dia', 82, V], ['ckd-kidney-function', 'egfr', 55, K], ['ckd-kidney-function', 'creat', 1.4, K]];
const NO_KIDNEY = FULL.filter(o => o[0] !== 'ckd-kidney-function');
const tmpLeft = () => fs.readdirSync(os.tmpdir()).filter(f => f.startsWith('emr-compat-')).length;

let env, dir, fake, C1, doctor, nurse, viewer, admin;
// A second app on the same database with other settings (the scratch database is wiped by setup(), so setup() is called once).
async function otherApp(opts) {
  const server = createApp(env.appPool, { quiet: true, contextSecret: SECRET, ...opts }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const c = client(base); assert.equal((await c.login('doctor1')).status, 200);
  return { c, close: () => new Promise(r => server.close(r)) };
}
test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u15c-'));
  fake = path.join(dir, 'fake'); fs.mkdirSync(fake);
  fs.writeFileSync(path.join(fake, 'ccis-cli.js'), "process.stderr.write('boom ' + process.argv.slice(2).join(' ') + '\\n'); process.exit(3);\n");
  env = await setup({ contextSecret: SECRET, ccisPath: CCIS || fake, ccisBundleFile: BUNDLE_FILE });
  const as = async u => { const c = client(env.base); assert.equal((await c.login(u)).status, 200); return c; };
  doctor = await as('doctor1'); nurse = await as('nurse1'); viewer = await as('viewer1'); admin = await as('admin1');
  C1 = await buildChain(env, { obs: FULL, outDir: path.join(dir, 'c1'), name: 'Compat Person One', mrn: 'U15C-0001' });
});
test.after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await env.close(); });

test('1. without CCIS_PATH and CCIS_BUNDLE_FILE the route says so in one sentence and runs nothing', async () => {
  const o = await otherApp({ ccisPath: '', ccisBundleFile: '' });
  try {
    const r = await o.c.get(`/api/cases/${C1.caseId}/ccis-compat`);
    assert.equal(r.status, 503); assert.equal(r.body.error, 'ccis_not_configured'); assert.match(r.body.message, /CCIS_PATH.*CCIS_BUNDLE_FILE/);
  } finally { await o.close(); }
});
test('2. who may ask: admin and doctor yes; nurse, viewer and a signed-out caller no', async () => {
  const url = `/api/cases/${C1.caseId}/ccis-compat`;
  assert.equal((await nurse.get(url)).status, 403); assert.equal((await viewer.get(url)).status, 403);
  assert.equal((await client(env.base).get(url)).status, 401);
  const r = await admin.get(url); assert.ok(r.status !== 403 && r.status !== 401, 'admin is let in: ' + r.status);
});
test('3. bad input: unknown case, odd id, any query parameter', async () => {
  assert.equal((await doctor.get('/api/cases/99999999/ccis-compat')).status, 404);
  assert.equal((await doctor.get('/api/cases/0/ccis-compat')).status, 404);
  const r = await doctor.get(`/api/cases/${C1.caseId}/ccis-compat?patient=1`);
  assert.equal(r.status, 400); assert.equal(r.body.error, 'unknown_parameter');
});
test('4. a CCIS command that fails gives 502 with a plain sentence, no path, no value, and an audit row without detail', async () => {
  const o = await otherApp({ ccisPath: fake, ccisBundleFile: BUNDLE_FILE });
  const failed = () => env.pool.query(`SELECT detail FROM audit_log WHERE action = 'ccis.compat.failed' AND entity_id = $1`, [String(C1.caseId)]).then(x => x.rows);
  try {
    const was = (await failed()).length;
    const r = await o.c.get(`/api/cases/${C1.caseId}/ccis-compat`);
    assert.equal(r.status, 502); assert.equal(r.body.error, 'ccis_failed'); assert.match(r.body.message, /could not run/);
    const text = JSON.stringify(r.body);
    assert.ok(!text.includes(dir) && !text.includes(os.tmpdir()), 'no path in the answer');
    const a = await failed();
    assert.equal(a.length, was + 1); assert.deepEqual(a[a.length - 1].detail, {});
  } finally { await o.close(); }
});
test('5. the same case gives the same sentences as the CCIS script run on that case\'s own export', { skip: SKIP }, async () => {
  const r = await doctor.get(`/api/cases/${C1.caseId}/ccis-compat`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.sentences.length > 0 && r.body.sentences.every(s => typeof s === 'string' && s.length > 0));
  const direct = await compatStudioCcis({ envelopeFile: C1.exp.path, bundleFile: BUNDLE_FILE, ccisPath: CCIS, outDir: path.join(dir, 'direct') });
  assert.deepEqual(r.body.sentences, direct.sentences);
  assert.equal(r.body.pathway, 'dm-ckd');
});
test('6. it logs no export, leaves no temporary folder, writes counts-only audit rows, and repeats exactly', { skip: SKIP }, async () => {
  const n = () => env.pool.query('SELECT count(*)::int n FROM context_exports WHERE case_id = $1', [C1.caseId]).then(x => x.rows[0].n);
  const before = await n(), left = tmpLeft();
  const a = await doctor.get(`/api/cases/${C1.caseId}/ccis-compat`), b = await doctor.get(`/api/cases/${C1.caseId}/ccis-compat`);
  assert.deepEqual(a.body, b.body);
  assert.equal(await n(), before, 'checking is not an export');
  assert.equal(tmpLeft(), left, 'the temporary folder is removed');
  const rows = (await env.pool.query(`SELECT detail FROM audit_log WHERE action = 'ccis.compat' AND entity_id = $1`, [String(C1.caseId)])).rows;
  assert.ok(rows.length >= 2);
  for (const r of rows) assert.deepEqual(Object.keys(r.detail).sort(), ['observations', 'pathway', 'sentences']);
  const text = JSON.stringify(rows) + JSON.stringify(a.body);
  for (const bad of ['Compat Person', 'U15C-', caseRef(SECRET, C1.caseId), '1.4', V]) assert.ok(!text.includes(bad), 'no identity, reference or value: ' + bad);
});
test('7. a case without kidney results is told so in words', { skip: SKIP }, async () => {
  const pid = (await env.pool.query("SELECT id FROM pathways WHERE slug = 'dm-ckd'")).rows[0].id;
  const c = await openCase({ doctor, pathwayId: pid, title: 'No kidney', name: 'Compat Person Four', mrn: 'U15C-0006' });
  const sets = Object.fromEntries((await env.pool.query('SELECT a.id, s.slug FROM case_applied_sets a JOIN element_sets s ON s.id = a.element_set_id WHERE a.case_id = $1', [c.caseId])).rows.map(r => [r.slug, r.id]));
  const post = await doctor.post(`/api/cases/${c.caseId}/observations`, { observations: NO_KIDNEY.map(([slug, fieldKey, value, effectiveAt]) => ({ appliedSetId: sets[slug], fieldKey, value, effectiveAt, sourceType: 'clinician' })) });
  assert.equal(post.status, 201, JSON.stringify(post.body));
  const r = await doctor.get(`/api/cases/${c.caseId}/ccis-compat`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.sentences.some(s => /^This case has no (recorded|usable) .*(egfr|creat)/.test(s)), r.body.sentences.join('\n'));
});
