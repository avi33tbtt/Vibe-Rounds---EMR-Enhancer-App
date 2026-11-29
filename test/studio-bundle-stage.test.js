'use strict';
// Row G3b (Studio tracker): the Studio-built dm-ckd bundle (G3a fixture) staged and accepted through the real routes. No code change; runs the chain once.
// Needs PostgreSQL (TEST_DATABASE_URL). Prototype. Synthetic data only. Not for clinical use. Native path only: no FHIR (ED-20).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setup, client, reviewers } = require('./helpers');

const FILE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'studio', 'dm-ckd-package-bundle.json'), 'utf8'));
const LABELS = FILE.artefacts.flatMap(a => (a.document.fields || []).map(f => f.label)).filter(Boolean);
let env, R, S;
const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const rows = async (sql, args) => (await env.pool.query(sql, args)).rows;
const count = async t => Number((await rows(`SELECT count(*) n FROM ${t}`))[0].n);
const acceptPath = (c, id, rowVersion = 1) => c.post(`/api/import/package-proposals/${id}/accept-pathway`, { rowVersion });

test.before(async () => {
  env = await setup(); R = await reviewers(env.base); S = {};
  const d = await as('doctor1'), admin = await as('admin1');
  S.nurse = await as('nurse1');
  S.stage = await d.post('/api/import/packages', FILE);
  S.nurseStage = await S.nurse.post('/api/import/packages', FILE);
  S.again = await d.post('/api/import/packages', FILE);
  const proposals = S.stage.body.import.proposals;
  S.sets = proposals.filter(p => p.kind === 'set'); S.paths = proposals.filter(p => p.kind === 'pathway');
  S.setAccepts = []; for (const p of S.sets) S.setAccepts.push(await d.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: 1 }));
  S.dmckd = S.paths.find(p => p.slug === 'dm-ckd');
  S.early = await acceptPath(d, S.dmckd.id);
  for (const a of S.setAccepts) {
    const id = a.body.setId;
    await d.post(`/api/element-sets/${id}/versions/1/submit`, {});
    for (const inf of [R.inf1, R.inf2]) { const r = await inf.post(`/api/element-sets/${id}/versions/1/approve`, { reason: 'Test approval' }); if (r.body && r.body.status === 'reviewed') break; }
    const p = await admin.post(`/api/element-sets/${id}/versions/1/publish`, {});
    if (p.status !== 200) throw new Error('publish failed: ' + JSON.stringify(p.body));
  }
  S.pathAccepts = []; for (const p of S.paths) S.pathAccepts.push(await acceptPath(d, p.id));
  S.second = await acceptPath(d, S.paths[0].id); S.setAgain = await d.post(`/api/import/package-proposals/${S.sets[0].id}/accept`, { rowVersion: 1 });
});
test.after(async () => { await env.close(); });

test('1. stage: 201, 15 artefacts, 10 elements ready, 3 pathways, 0 blockers, 13 proposals all ready', async () => {
  assert.equal(S.stage.status, 201, JSON.stringify(S.stage.body));
  const imp = S.stage.body.import;
  assert.deepEqual([imp.summary.artefacts, imp.summary.elements, imp.summary.ready, imp.summary.pathways, imp.summary.blockers], [15, 10, 10, 3, 0]);
  const r = await rows('SELECT kind, ready FROM package_proposals');
  assert.equal(r.length, 13); assert.ok(r.every(x => x.ready)); assert.equal(r.filter(x => x.kind === 'set').length, 10);
});

test('2. the same file again is 409 already_staged; a nurse is 403 and writes nothing', async () => {
  assert.equal(S.again.status, 409); assert.equal(S.again.body.error, 'already_staged'); assert.equal(S.again.body.importId, S.stage.body.import.id);
  assert.equal(S.nurseStage.status, 403); assert.equal(await count('package_imports'), 1);
});

test('3. the 10 set proposals accept as draft version 1 with the artefact checksum and the doctor as creator', async () => {
  assert.ok(S.setAccepts.every(a => a.status === 200), JSON.stringify(S.setAccepts.map(a => a.status)));
  const r = await rows(`SELECT v.version, v.source_checksum, u.username FROM element_set_versions v JOIN users u ON u.id = v.created_by WHERE v.source_artefact_id IS NOT NULL`);
  assert.equal(r.length, 10); assert.ok(r.every(x => x.version === 1 && x.username === 'doctor1' && /^[0-9a-f]{64}$/.test(x.source_checksum)));
});

test('4. before any set is published, dm-ckd is 409 member_not_published naming slugs only', () => {
  assert.equal(S.early.status, 409); assert.equal(S.early.body.error, 'member_not_published');
  assert.ok(!/[<>]/.test(S.early.body.message) && S.early.body.sets.every(s => /^[a-z0-9][a-z0-9_-]*$/.test(s)));
});

test('5. after publish the 3 pathways accept as draft v1 with steps in order, entry form and contexts stored', async () => {
  assert.ok(S.pathAccepts.every(a => a.status === 200), JSON.stringify(S.pathAccepts.map(a => a.body)));
  const v = await rows(`SELECT v.id, pa.slug, v.entry_form, v.contexts, v.status, (SELECT count(*) FROM pathway_version_steps s WHERE s.pathway_version_id = v.id)::int AS steps FROM pathway_versions v JOIN pathways pa ON pa.id = v.pathway_id ORDER BY pa.slug`);
  assert.deepEqual(v.map(x => x.slug), ['ckd', 'dm', 'dm-ckd']);
  assert.ok(v.every(x => x.status === 'draft' && x.steps > 0 && x.entry_form && Array.isArray(x.contexts)));
  const pos = await rows('SELECT pathway_version_id, array_agg(position ORDER BY position) p FROM pathway_version_steps GROUP BY 1');
  for (const x of pos) assert.deepEqual(x.p, x.p.map((_, i) => i + 1));
});

test('6. a second accept of the same pathway or set is 409', () => {
  assert.equal(S.second.status, 409); assert.equal(S.second.body.error, 'proposal_final');
  assert.equal(S.setAgain.status, 409);
});

test('7. audit: one stage, 10 set accepts, 3 pathway accepts, refusals logged, no label text in any detail', async () => {
  const n = async a => (await rows('SELECT count(*) n FROM audit_log WHERE action = $1', [a]))[0].n;
  assert.deepEqual([await n('import.package_stage'), await n('import.package_accept'), await n('import.package_accept_pathway')].map(Number), [1, 10, 3]);
  assert.ok(Number(await n('import.package_accept_refused')) >= 1);
  const all = JSON.stringify(await rows(`SELECT detail FROM audit_log WHERE action LIKE 'import.%'`));
  for (const l of LABELS.slice(0, 40)) assert.ok(!all.includes(l), 'label in audit');
});

test('8. nothing was enabled: no rule, no case, no published pathway version', async () => {
  for (const t of ['rule_packs', 'rule_pack_pins', 'rule_fires', 'clinical_cases', 'case_applied_pathways']) assert.equal(await count(t), 0, t);
  assert.equal((await rows(`SELECT count(*) n FROM pathway_versions WHERE status = 'published'`))[0].n, '0');
});
