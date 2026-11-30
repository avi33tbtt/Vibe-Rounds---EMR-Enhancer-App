'use strict';
// Row G3c1b (Studio tracker): the real CCIS CLI run on a real EMR export, record imported and acknowledged. Needs PostgreSQL (TEST_DATABASE_URL).
// Cases 2 to 8 need a CCIS checkout with market-ecosystem/ (CCIS_PATH) and are skipped, with the reason printed, without it.
// Prototype. Synthetic data only. Not for clinical use. Native path only: no FHIR (ED-20). The CCIS parameters are test-only placeholders.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup } = require('./helpers');
const { buildChain, BUNDLE_FILE } = require('./studio-chain');
const { runStudioCcis } = require('../scripts/studio-ccis-run');
const { importRun } = require('../scripts/demo-bridge');

const CCIS = process.env.CCIS_PATH, SKIP = CCIS ? false : 'CCIS_PATH is not set (a CCIS checkout with market-ecosystem/)';
const FX = CCIS && path.join(CCIS, 'ccis', 'fixtures', 'ecosystem', 'dm-ckd-acceptance');
const J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const V = '2026-03-10T09:00:00Z', G = '2026-03-05T08:00:00Z', K = '2026-03-01T12:00:00Z';
const OBS = [['core-vitals', 'hr', 78, V], ['core-vitals', 'bp_sys', 128, V], ['core-vitals', 'bp_dia', 82, V], ['dm-glycaemic-monitoring', 'glu', 140, G],
  ['dm-glycaemic-monitoring', 'hba1c', 7.1, '2026-01-10T12:00:00Z'], ['dm-glycaemic-monitoring', 'hba1c', 6.8, '2026-02-20T12:00:00Z'], ['ckd-kidney-function', 'egfr', 55, K], ['ckd-kidney-function', 'creat', 1.4, K]];
let env, dir, C, WANT, params, R1, R2, imp, imp2, ack, list;

test.before(async () => {
  env = await setup({ contextSecret: 'studio-ccis-secret-studio-ccis-secret-12' }); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g3c1b-'));
  if (!CCIS) return;
  C = await buildChain(env, { obs: OBS, outDir: dir, name: 'Synthetic Run Person', mrn: 'G3C1B-0001' });
  WANT = J(path.join(FX, 'case.expected.json')); params = path.join(dir, 'params.json'); fs.writeFileSync(params, JSON.stringify(WANT.parameters));
  const a = { envelopeFile: C.exp.path, bundleFile: BUNDLE_FILE, ccisPath: CCIS, at: WANT.evaluationTime, paramsFile: params };
  R1 = await runStudioCcis({ ...a, outDir: path.join(dir, 'one') }); R2 = await runStudioCcis({ ...a, outDir: path.join(dir, 'two') });
  imp = await importRun({ base: env.base, username: 'doctor1', password: C.PW, caseId: C.caseId, recordPath: R1.recordPath });
  imp2 = await importRun({ base: env.base, username: 'doctor1', password: C.PW, caseId: C.caseId, recordPath: R1.recordPath });
  list = (await C.doctor.get(`/api/cases/${C.caseId}/ccis-runs`)).body.runs;
  ack = await C.doctor.post(`/api/ccis-runs/${list[0].id}/ack`, { note: 'G3c1b note text' });
});
test.after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await env.close(); });

test('1. bad arguments are refused with no path in the message', async () => {
  const a = { envelopeFile: 'e.json', bundleFile: BUNDLE_FILE, ccisPath: dir, outDir: dir, at: '2026-03-10T12:00:00Z', paramsFile: 'p.json' };
  for (const [bad, re] of [[{ at: 'yesterday' }, /^at must/], [{ ccisPath: undefined }, /^ccisPath is required/], [{ ccisPath: dir }, /^ccis-cli\.js not found/], [{ paramsFile: undefined }, /are required/]]) {
    await assert.rejects(runStudioCcis({ ...a, ...bad }), e => re.test(e.message) && !e.message.includes(dir) && !e.message.includes('e.json'));
  }
});
test('2. the real run on the real export is completed with 15 results', { skip: SKIP }, () => { assert.equal(R1.status, 'completed'); assert.equal(R1.record.results.length, 15); });
test('3. every hand-calculated result matches (0 differ)', { skip: SKIP }, () => {
  const bad = WANT.results.filter(w => {
    const hit = R1.record.results.find(r => r.outputId === w.outputId && (w.analytic === undefined || r['x-analytic'] === w.analytic));
    return !hit || !(w.label !== undefined ? hit.value?.label === w.label : w.state !== undefined ? hit.state === w.state : hit.value?.amount === w.value);
  }).map(w => w.outputId);
  assert.deepEqual(bad, []); assert.equal(WANT.results.length, 15);
});
test('4. two runs on the same export give identical record bytes', { skip: SKIP }, () => assert.equal(fs.readFileSync(R1.recordPath, 'utf8'), fs.readFileSync(R2.recordPath, 'utf8')));
test('5. the export file is unchanged: its hash is the one in the record and in context_exports', { skip: SKIP }, async () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(C.exp.path)).digest('hex');
  assert.equal(sha, C.exp.sha256); assert.equal(R1.record['x-envelopeSha256'], sha);
  assert.ok((await env.pool.query('SELECT 1 FROM context_exports WHERE case_id = $1 AND envelope_sha256 = $2', [C.caseId, sha])).rows.length === 1);
});
test('6. import 201, stored record equals the file; again is alreadyImported; acknowledge 201; read back', { skip: SKIP }, () => {
  assert.equal(imp.httpStatus, 201); assert.equal(imp.status, 'completed'); assert.equal(imp2.alreadyImported, true);
  assert.equal(list.length, 1); assert.deepEqual(list[0].run_record, J(R1.recordPath)); assert.equal(ack.status, 201); assert.equal(ack.body.ack.acknowledged_by, 'doctor1');
});
test('7. audit: export, import, ack only; no value or note text in any detail', { skip: SKIP }, async () => {
  const a = (await env.pool.query(`SELECT action, detail::text AS d FROM audit_log WHERE action IN ('context.export','ccis.import','ccis.ack') ORDER BY id`)).rows;
  assert.deepEqual(a.map(x => x.action), ['context.export', 'ccis.import', 'ccis.ack']); assert.ok(!a.some(x => /G3c1b note text|Synthetic Run Person|G3C1B-0001/.test(x.d)));
});
test('8. difference report (ED-150): observations equal on concept, kind, value, unit, instant; they differ only in the listed members', { skip: SKIP }, () => {
  const key = o => o.concept.id + '|' + new Date(o.effective.value).getTime() + '|' + JSON.stringify(o.value);
  const mine = J(R1.mappedFile).observations.sort((a, b) => key(a).localeCompare(key(b))), theirs = J(path.join(FX, 'case.envelope.json')).observations.sort((a, b) => key(a).localeCompare(key(b)));
  assert.equal(mine.length, theirs.length);
  const differ = new Set();
  mine.forEach((m, i) => {
    const t = theirs[i];
    for (const f of ['kind', 'unit']) assert.equal(m[f], t[f]);
    assert.equal(key(m), key(t));
    for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) if (JSON.stringify(m[k]) !== JSON.stringify(t[k])) differ.add(k);
  });
  assert.deepEqual([...differ].sort(), ['effective', 'id', 'provenance', 'recorded']);   // `effective` differs in text only (milliseconds); the instant is asserted equal above
});
