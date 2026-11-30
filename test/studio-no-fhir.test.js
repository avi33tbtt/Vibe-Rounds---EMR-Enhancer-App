'use strict';
// Row G3d (Studio tracker): no FHIR resource is read or written on the G3a to G3c path. Needs PostgreSQL (TEST_DATABASE_URL). Runs without CCIS_PATH.
// Prototype. Synthetic data only. Not for clinical use. Native path only (ED-20). Test only: no code change.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup } = require('./helpers');
const { buildChain, BUNDLE } = require('./studio-chain');
const { mapStudioEnvelope } = require('../scripts/studio-map');
const { runWithRecord } = require('../scripts/studio-bundle-run');

const ROOT = path.join(__dirname, '..');
const RECORD = path.join(__dirname, 'fixtures', 'ccis', 'run-record-good-completed.json');
const SCRIPTS = ['studio-bundle-run', 'studio-map', 'studio-ccis-run', 'demo-bridge', 'demo-map'].map(n => path.join(ROOT, 'scripts', n + '.js'));
const V = '2026-03-10T09:00:00Z', K = '2026-03-01T12:00:00Z';
const OBS = [['core-vitals', 'hr', 78, V], ['core-vitals', 'bp_sys', 128, V], ['ckd-kidney-function', 'egfr', 55, K]];
const BAD_PATH = /fhir|questionnaire|sdc|\$extract|\$populate|\/api\/import\/bundles/i;
// First FHIR-shaped thing in a value, as a path string, or null.
const fhirIn = (v, at = '$') => {
  if (typeof v === 'string') return /^https?:\/\/hl7\.org\/fhir/i.test(v) ? at : null;
  if (!v || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v)) { if (k === 'resourceType') return `${at}.${k}`; const r = fhirIn(x, `${at}.${k}`); if (r) return r; }
  return null;
};
let env, dir, C, E, M, REC, urls = [], realFetch;

test.before(async () => {
  realFetch = globalThis.fetch;
  globalThis.fetch = (u, ...a) => { urls.push(String(u && u.url ? u.url : u)); return realFetch(u, ...a); };
  env = await setup({ contextSecret: 'studio-nofhir-secret-studio-nofhir-secret-1' }); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g3d-'));
  C = await buildChain(env, { obs: OBS, outDir: dir, name: 'Synthetic NoFhir Person', mrn: 'G3D-0001' });
  const run = await runWithRecord({ base: env.base, password: C.PW, caseId: C.caseId, outDir: dir, recordFile: RECORD, runId: 'run-g3d-0001' });   // stamps the export hash, imports
  E = JSON.parse(fs.readFileSync(run.envelopePath, 'utf8')); M = mapStudioEnvelope(E, BUNDLE); REC = JSON.parse(fs.readFileSync(run.recordPath, 'utf8'));
  const list = (await C.doctor.get(`/api/cases/${C.caseId}/ccis-runs`)).body.runs;
  await C.doctor.post(`/api/ccis-runs/${list[0].id}/ack`, { note: 'G3d note text' });
});
test.after(async () => { globalThis.fetch = realFetch; fs.rmSync(dir, { recursive: true, force: true }); await env.close(); });

test('1. the Studio bundle has no FHIR shape', () => assert.equal(fhirIn(BUNDLE), null));
test('2. the exported envelope has no FHIR shape', () => { assert.ok(E.applied && E.applied.pathways.length); assert.equal(fhirIn(E), null); });
test('3. the mapped envelope and the run record have no FHIR shape', () => { assert.ok(M !== E); assert.equal(fhirIn(M), null); assert.equal(fhirIn(REC), null); });
test('4. the path scripts do not require fhir, sdc or questionnaire code', () => {
  for (const f of SCRIPTS) { const src = fs.readFileSync(f, 'utf8'); const bad = [...src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]).filter(r => /fhir|sdc|questionnaire/i.test(r)); assert.deepEqual(bad, [], path.basename(f)); }
});
test('5. the path scripts hold no resourceType, Questionnaire or Bundle literal', () => {
  for (const f of SCRIPTS) assert.ok(!/resourceType|['"`]Questionnaire['"`]|['"`]Bundle['"`]/.test(fs.readFileSync(f, 'utf8')), path.basename(f));
});
test('6. every request in the chain stays on 127.0.0.1 and none is on a FHIR route', () => {
  assert.ok(urls.length > 20, 'the spy saw the chain: ' + urls.length);
  for (const u of urls) { assert.ok(u.startsWith('http://127.0.0.1:'), 'host: ' + u); assert.ok(!BAD_PATH.test(u.slice(u.indexOf('/', 8))), 'path: ' + u); }
});
test('7. audit has no FHIR word and the four native actions come in order', async () => {
  const all = (await env.pool.query('SELECT action FROM audit_log ORDER BY id')).rows.map(r => r.action);
  assert.deepEqual(all.filter(a => /fhir|questionnaire|sdc/i.test(a)), []);
  const native = all.filter(a => ['case.pathway_apply', 'context.export', 'ccis.import', 'ccis.ack'].includes(a)).filter((a, i, l) => a !== l[i - 1]);   // two exports in a row count once
  assert.deepEqual(native, ['case.pathway_apply', 'context.export', 'ccis.import', 'ccis.ack']);
});
test('8. the FHIR Bundle staging table has no rows', async () => {
  assert.equal((await env.pool.query('SELECT count(*)::int n FROM import_bundles')).rows[0].n, 0);
});
