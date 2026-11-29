'use strict';
// Row G3c (Studio tracker): case on the imported Studio pathway, envelope export, run record import, acknowledge. Needs PostgreSQL (TEST_DATABASE_URL).
// Prototype. Synthetic data only. Not for clinical use. Native path only: no FHIR (ED-20).
// The run record is a CCIS fixture (run-record-good-completed.json), NOT a real CCIS CLI run on this envelope: that is row G3c1.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup, client, reviewers } = require('./helpers');
const { publishPathway, openCase, runWithRecord } = require('../scripts/studio-bundle-run');
const { importRun } = require('../scripts/demo-bridge');

const FILE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'studio', 'dm-ckd-package-bundle.json'), 'utf8'));
const RECORD = path.join(__dirname, 'fixtures', 'ccis', 'run-record-good-completed.json');
const SECRET = 'studio-run-secret-studio-run-secret-12';
let env, S, dir, doctor, admin;
const bare = c => String(c).replace(/^sha256:/, '');
const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const rows = async (sql, args) => (await env.pool.query(sql, args)).rows;
const acceptPath = (c, id) => c.post(`/api/import/package-proposals/${id}/accept-pathway`, { rowVersion: 1 });

test.before(async () => {
  env = await setup({ contextSecret: SECRET }); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g3c-')); S = {};
  const R = await reviewers(env.base); doctor = await as('doctor1'); admin = await as('admin1');
  const stage = await doctor.post('/api/import/packages', FILE); assert.equal(stage.status, 201);
  const props = stage.body.import.proposals;
  for (const p of props.filter(x => x.kind === 'set')) {
    const a = await doctor.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: 1 }); const id = a.body.setId;
    await doctor.post(`/api/element-sets/${id}/versions/1/submit`, {});
    for (const inf of [R.inf1, R.inf2]) { const r = await inf.post(`/api/element-sets/${id}/versions/1/approve`, { reason: 'Test approval' }); if (r.body && r.body.status === 'reviewed') break; }
    assert.equal((await admin.post(`/api/element-sets/${id}/versions/1/publish`, {})).status, 200);
  }
  S.accepts = {}; for (const p of props.filter(x => x.kind === 'pathway')) S.accepts[p.slug] = await acceptPath(doctor, p.id);
  S.pid = S.accepts['dm-ckd'].body.pathwayId || (await rows(`SELECT id FROM pathways WHERE slug = 'dm-ckd'`))[0].id;
  S.nurseTry = await (await as('nurse1')).post(`/api/pathways/${S.pid}/versions/1/publish`, {});
  S.docTry = await doctor.post(`/api/pathways/${S.pid}/versions/1/publish`, {});
  S.pub = await publishPathway({ admin, pathwayId: S.pid });
  S.c = await openCase({ doctor, pathwayId: S.pid, title: 'G3c case', name: 'Synthetic Gtc Person', mrn: 'G3C-0001' });
  S.again = await doctor.post(`/api/cases/${S.c.caseId}/applied-pathways`, { pathwayId: S.pid, version: 1 });
  S.run = await runWithRecord({ base: env.base, password: 'test-password-1', caseId: S.c.caseId, outDir: dir, recordFile: RECORD, runId: 'run-g3c-0001' });
  S.runAgain = await importRun({ base: env.base, username: 'doctor1', password: 'test-password-1', caseId: S.c.caseId, recordPath: S.run.recordPath });
  S.list = (await doctor.get(`/api/cases/${S.c.caseId}/ccis-runs`)).body.runs;
  S.ack = await doctor.post(`/api/ccis-runs/${S.list[0].id}/ack`, { note: 'G3c note text' });
  S.ack2 = await doctor.post(`/api/ccis-runs/${S.list[0].id}/ack`, {});
});
test.after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await env.close(); });

test('1. publish dm-ckd: admin 200, a doctor and a nurse 403', () => {
  assert.equal(S.pub.version.status, 'published'); assert.equal(S.docTry.status, 403); assert.equal(S.nurseTry.status, 403);
});
test('2. apply to a case: sets pinned; a second apply is 409 nothing_to_apply', async () => {
  assert.ok(S.c.appliedSetIds.length >= 1 && S.c.appliedSetIds.length <= 10);
  assert.equal(S.again.status, 409); assert.equal(S.again.body.error, 'nothing_to_apply');
});
test('3. envelope: names dm-ckd with its source checksum; no patient name or MRN in the bytes', async () => {
  const bytes = fs.readFileSync(S.run.envelopePath, 'utf8'); const e = JSON.parse(bytes);
  const p = e.applied.pathways.find(x => /dm-ckd/.test(x.id)); assert.ok(p, 'dm-ckd is in applied.pathways');
  assert.equal(e.applied.elements.length, S.c.appliedSetIds.length);
  const art = FILE.artefacts.find(x => bare(x.checksum) === p['x-source'].checksum); assert.ok(art, 'x-source checksum is a bundle artefact'); assert.equal(p['x-source'].artefactId, art.document.manifest.id);
  assert.ok(e.applied.elements.every(x => x['x-source'] && FILE.artefacts.some(y => bare(y.checksum) === x['x-source'].checksum)));
  assert.ok(!bytes.includes('Synthetic Gtc Person') && !bytes.includes('G3C-0001'));
});
test('4. the export is logged with the hash of the file on disk', async () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(S.run.envelopePath)).digest('hex');
  assert.equal(sha, S.run.envelopeSha256);
  assert.ok((await rows('SELECT envelope_sha256 FROM context_exports WHERE case_id = $1', [S.c.caseId])).some(r => r.envelope_sha256 === sha));
});
test('5. record import: 201, imported by doctor1, export hash kept; the same record again is alreadyImported', () => {
  assert.equal(S.run.httpStatus, 201); assert.equal(S.run.alreadyImported, false);
  assert.equal(S.list.length, 1); assert.equal(S.list[0].imported_by, 'doctor1'); assert.equal(S.list[0].run_record['x-envelopeSha256'], S.run.envelopeSha256);
  assert.equal(S.runAgain.alreadyImported, true);
});
test('6. a record naming another case ref is refused and stores nothing', async () => {
  const rec = JSON.parse(fs.readFileSync(S.run.recordPath, 'utf8')); rec.id = 'run-g3c-other'; rec.snapshot.case = { ref: 'case-not-this-one' };
  const before = (await rows('SELECT count(*) n FROM ccis_runs'))[0].n;
  const r = await doctor.raw('POST', `/api/cases/${S.c.caseId}/ccis-runs`, rec);
  assert.ok(r.status >= 400 && r.status < 500, String(r.status));
  assert.equal((await rows('SELECT count(*) n FROM ccis_runs'))[0].n, before);
});
test('7. acknowledge: 201 by the session user; a second ack is 409; read back shows one', async () => {
  assert.equal(S.ack.status, 201); assert.equal(S.ack.body.ack.acknowledged_by, 'doctor1'); assert.equal(S.ack2.status, 409);
  assert.equal((await doctor.get(`/api/cases/${S.c.caseId}/ccis-runs`)).body.runs[0].acks.length, 1);
});
test('8. audit: apply, export, import, ack in order; no note text or label in details (the record is a CCIS fixture, not a real run: G3c1)', async () => {
  const a = await rows(`SELECT action, detail::text AS d FROM audit_log WHERE action IN ('case.pathway_apply','context.export','ccis.import','ccis.ack') ORDER BY id`);
  assert.deepEqual(a.map(x => x.action), ['case.pathway_apply', 'context.export', 'ccis.import', 'ccis.ack']);
  assert.ok(!a.some(x => x.d.includes('G3c note text')));
  assert.equal(S.list[0].run_record.id, 'run-g3c-0001');
});
