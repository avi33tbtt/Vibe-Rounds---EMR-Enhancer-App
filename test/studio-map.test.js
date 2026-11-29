'use strict';
// Row G3c1a (Studio tracker): a real EMR envelope mapped to CCIS names from the Studio bundle. Needs PostgreSQL (TEST_DATABASE_URL).
// Prototype. Synthetic data only. Not for clinical use. Native path only: no FHIR (ED-20). No CCIS code runs here (that is G3c1b).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020');
const { setup, client, reviewers } = require('./helpers');
const { openCase, publishPathway } = require('../scripts/studio-bundle-run');
const { exportEnvelope } = require('../scripts/demo-bridge');
const { mapStudioEnvelope } = require('../scripts/studio-map');

const FILE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'studio', 'dm-ckd-package-bundle.json'), 'utf8'));
const C = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'contracts', f), 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true }); ajv.addSchema(C('manifest.schema.json'));
const validate = ajv.compile(C('context-envelope.schema.json'));
let env, dir, E, M, before;
const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const clone = x => JSON.parse(JSON.stringify(x));
const refuse = (e, re) => assert.throws(() => mapStudioEnvelope(e, FILE), err => re.test(err.message) && !/<|>|secret/.test(err.message));

test.before(async () => {
  env = await setup({ contextSecret: 'studio-map-secret-studio-map-secret-123' }); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g3c1a-'));
  const R = await reviewers(env.base), doctor = await as('doctor1'), admin = await as('admin1');
  const props = (await doctor.post('/api/import/packages', FILE)).body.import.proposals;
  for (const p of props.filter(x => x.kind === 'set')) {
    const id = (await doctor.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: 1 })).body.setId;
    await doctor.post(`/api/element-sets/${id}/versions/1/submit`, {});
    for (const inf of [R.inf1, R.inf2]) { const r = await inf.post(`/api/element-sets/${id}/versions/1/approve`, { reason: 'Test approval' }); if (r.body && r.body.status === 'reviewed') break; }
    assert.equal((await admin.post(`/api/element-sets/${id}/versions/1/publish`, {})).status, 200);
  }
  let pid; for (const p of props.filter(x => x.kind === 'pathway')) { const a = await doctor.post(`/api/import/package-proposals/${p.id}/accept-pathway`, { rowVersion: 1 }); if (p.slug === 'dm-ckd') pid = a.body.pathwayId; }
  await publishPathway({ admin, pathwayId: pid });
  const c = await openCase({ doctor, pathwayId: pid, title: 'G3c1a case', name: 'Synthetic Map Person', mrn: 'G3C1A-0001' });
  const sets = Object.fromEntries((await env.pool.query('SELECT a.id, s.slug FROM case_applied_sets a JOIN element_sets s ON s.id = a.element_set_id WHERE a.case_id = $1', [c.caseId])).rows.map(r => [r.slug, r.id]));
  const at = '2026-11-20T09:00:00+05:45', o = (slug, fieldKey, extra) => ({ appliedSetId: sets[slug], fieldKey, effectiveAt: at, sourceType: 'clinician', ...extra });
  const post = await doctor.post(`/api/cases/${c.caseId}/observations`, { observations: [o('core-vitals', 'hr', { value: 78 }), o('core-vitals', 'bp_sys', { value: 121 }), o('ckd-kidney-function', 'egfr', { value: 52.5 }), o('ckd-kidney-function', 'uacr', { unknown: true })] });
  assert.equal(post.status, 201, JSON.stringify(post.body));
  const x = await exportEnvelope({ base: env.base, username: 'doctor1', password: 'test-password-1', caseId: c.caseId, outDir: dir });
  E = JSON.parse(fs.readFileSync(x.path, 'utf8')); before = clone(E); M = mapStudioEnvelope(E, FILE);
});
test.after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await env.close(); });

test('1. the 10 applied elements and the pathway take the bundle artefact ids and versions; no x-source is left', () => {
  const ids = FILE.artefacts.map(a => a.document.manifest.id);
  assert.equal(M.applied.elements.length, 10); assert.ok(M.applied.elements.every(x => ids.includes(x.id) && x.version === '0.1.0' && !('x-source' in x)));
  assert.deepEqual(M.applied.pathways.map(p => [p.id, p.version, 'x-source' in p]), [['dm-ckd', '0.1.0', false]]);
});
test('2. the observations map to <artefact id>.<kebab key> and keep kind, value, unit and state', () => {
  const by = Object.fromEntries(M.observations.map(o => [o.concept.id, o]));
  assert.deepEqual(Object.keys(by).sort(), ['ckd.kidney-function.egfr', 'ckd.kidney-function.uacr', 'core.vitals.bp-sys', 'core.vitals.hr']);
  assert.equal(by['core.vitals.bp-sys'].value, 121); assert.equal(by['core.vitals.hr'].kind, 'integer'); assert.equal(by['core.vitals.hr'].value, 78);
  assert.deepEqual([by['ckd.kidney-function.egfr'].kind, by['ckd.kidney-function.egfr'].value], ['quantity', 52.5]);
  assert.ok(by['ckd.kidney-function.egfr'].unit); assert.equal(by['ckd.kidney-function.uacr'].state, 'unknown');
});
test('3. the input envelope is unchanged', () => assert.deepEqual(E, before));
test('4. the mapped envelope passes the vendored CCIS envelope schema', () => assert.ok(validate(M), JSON.stringify(validate.errors)));
test('5. a missing source, an element or field not in the bundle, and an unsupported kind are refused by code and id only', () => {
  const a = clone(E); delete a.applied.elements[0]['x-source']; refuse(a, /^G3C1-NO-SOURCE /);
  const b = clone(E); b.applied.elements[0]['x-source'].artefactId = 'x.<b>nope'; refuse(b, /^G3C1-NOT-IN-BUNDLE /);
  const c = clone(E); c.observations[0].concept.id = 'core-vitals.<script>'; refuse(c, /^G3C1-NO-FIELD /);
  const d = clone(E); d.observations[0].kind = 'code'; refuse(d, /^G3C1-KIND /);
  const e = clone(E); e.observations[0].concept.id = 'unclassified'; refuse(e, /^G3C1-NO-FIELD /);
});
test('6. the same input gives the same output', () => assert.deepEqual(mapStudioEnvelope(E, FILE), M));
test('7. boolean and datetime kinds map as they are', () => {
  const a = clone(E); a.observations[0].kind = 'boolean'; a.observations[0].value = true; a.observations[1].kind = 'datetime'; a.observations[1].value = { value: '2026-11-20T09:00:00Z', zone: 'stated' };
  const m = mapStudioEnvelope(a, FILE); assert.deepEqual([m.observations[0].kind, m.observations[0].value, m.observations[1].kind, m.observations[1].value.zone], ['boolean', true, 'datetime', 'stated']);
});
test('8. source guard: no file, FHIR, network, clock or randomness in the module', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'studio-map.js'), 'utf8').replace(/^\/\/.*$/gm, '');
  for (const bad of [/require\(['"](fs|node:fs|child_process|http|https)['"]\)/, /fhir/i, /\bfetch\b/, /\bDate\b/, /Math\.random/, /\bprocess\./]) assert.ok(!bad.test(src), String(bad));
});
