'use strict';
// Task D18: scripts/seed-packages.js imports a built bundle through the real import and review routes. Needs TEST_DATABASE_URL.
// Fixtures are small synthetic CCIS documents. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, PW } = require('./helpers');
const { seedPackages } = require('../scripts/seed-packages');
const { seedLongitudinal } = require('../scripts/seed-longitudinal');

let env, C;
test.before(async () => { env = await setup(); C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); });
test.after(async () => { await env.close(); });

const sum = doc => C.checksumOf(C.canonicalize(doc).text);
const art = doc => ({ checksum: sum(doc), document: doc });
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }, { key: 'note-text', display: 'Note' }] };
const el = (id, name, concept, fid, units = ['/min']) => ({ manifest: man(id, 'contextual-element', name), intent: { purpose: 'Record information.' }, provenance: { origin: 'x', basis: 'Synthetic basis.' },
  fields: [{ key: 'f', label: 'Field', type: 'quantity', units, cardinality: { min: 0, max: 1 }, concept: loc(concept), 'x-emrFieldId': fid }] });
const pw = (id, name, ...ids) => ({ manifest: man(id, 'pathway', name), scope: 'Scope.', elements: ids.map(i => ({ id: i, type: 'contextual-element', range: '0.1.0' })), stages: [],
  entryForm: { sections: [{ id: 'main', label: 'Main', items: ids.map(i => ({ kind: 'element', element: i })) }] }, contexts: [{ id: 'ctx', label: 'Context', elements: ids }] });
const bundle = (...docs) => ({ format: 'ccis-package-bundle/1', artefacts: [TERMS, ...docs].map(art) });
const good = tag => bundle(el(tag + '.a', 'Secretive Alpha', 'pulse-rate', 'hr_bpm'), el(tag + '.b', 'Secretive Beta', 'note-text', 'note_x'), pw(tag + '.path', 'Secretive Path', tag + '.a', tag + '.b'));
const q = async (sql, a) => (await env.pool.query(sql, a)).rows;
const count = async t => Number((await q(`SELECT count(*) n FROM ${t}`))[0].n);
const run = (b, logs = []) => seedPackages({ base: env.base, password: PW, bundle: b, log: m => logs.push(m) });

test('1. a valid bundle: sets and pathway published, source columns kept', async () => {
  const b = good('sp1'), r = await run(b);
  assert.equal(r.sets, 2); assert.equal(r.pathways, 1); assert.deepEqual(r.skipped, []);
  const v = await q(`SELECT s.slug, v.status, v.source_artefact_id, v.source_checksum FROM element_set_versions v JOIN element_sets s ON s.id = v.element_set_id WHERE s.slug LIKE 'sp1-%' ORDER BY s.slug`);
  assert.deepEqual(v.map(x => [x.slug, x.status, x.source_artefact_id]), [['sp1-a', 'published', 'sp1.a'], ['sp1-b', 'published', 'sp1.b']]);
  assert.equal(v[0].source_checksum, sum(b.artefacts[1].document).replace('sha256:', ''));
  const p = await q(`SELECT v.status, v.source_checksum FROM pathway_versions v JOIN pathways p ON p.id = v.pathway_id WHERE p.slug = 'sp1-path'`);
  assert.equal(p[0].status, 'published'); assert.equal(p[0].source_checksum, sum(b.artefacts[3].document).replace('sha256:', ''));
});

test('2. a second run with the same bundle changes nothing', async () => {
  const b = good('sp2'); await run(b);
  const before = [await count('element_sets'), await count('element_set_versions'), await count('pathways'), await count('pathway_versions'), await count('package_imports')];
  const r = await run(b);
  assert.deepEqual([await count('element_sets'), await count('element_set_versions'), await count('pathways'), await count('pathway_versions'), await count('package_imports')], before);
  assert.equal(r.sets, 2); assert.equal(r.pathways, 1);
});

test('3. a proposal with a blocker is skipped and reported by code; the others still import', async () => {
  const b = bundle(el('sp3.a', 'Alpha', 'pulse-rate', 'hr_bpm'), el('sp3.two', 'Two units', 'note-text', 'note_x', ['mg', 'g']));
  const r = await run(b);
  assert.equal(r.sets, 1); assert.equal(r.skipped.length, 1); assert.equal(r.skipped[0].slug, 'sp3-two'); assert.ok(r.skipped[0].codes.length >= 1);
  assert.equal((await q(`SELECT count(*)::int n FROM element_sets WHERE slug = 'sp3-two'`))[0].n, 0);
});

test('4. a bundle whose checksums are wrong imports nothing and the run fails plainly', async () => {
  const b = good('sp4'); b.artefacts.forEach(a => { a.checksum = 'sha256:' + '0'.repeat(64); });
  const before = await count('element_sets');
  await assert.rejects(run(b), /Staging failed/); assert.equal(await count('element_sets'), before);
});

test('5. everything went through the routes: audit rows exist for stage, accept and accept-pathway', async () => {
  await run(good('sp5'));
  for (const a of ['import.package_stage', 'import.package_accept', 'import.package_accept_pathway']) assert.ok((await q('SELECT count(*)::int n FROM audit_log WHERE action = $1', [a]))[0].n >= 1, a);
});

test('6. the longitudinal seed and the package seed run in one database', async () => {
  const l = await seedLongitudinal({ base: env.base, password: PW }); assert.equal(l.created, true);
  const r = await run(good('sp6')); assert.equal(r.sets, 2);
  assert.ok((await q(`SELECT count(*)::int n FROM pathways WHERE slug = 'sp6-path'`))[0].n === 1);
});

test('7. the log holds no artefact text, checksum or password, even for a hostile title', async () => {
  const bad = el('sp7.bad', '<img src=x onerror=alert(1)>', 'pulse-rate', 'hr_bpm');
  const logs = []; const r = await run(bundle(el('sp7.a', 'Secretive Alpha', 'note-text', 'note_x'), bad), logs);
  const all = JSON.stringify([logs, r]);
  assert.ok(!/Secretive|<img|onerror/.test(all)); assert.ok(!all.includes(PW)); assert.ok(!/[0-9a-f]{64}/.test(all));
  assert.equal(r.skipped.length, 1);
});

test('8. a wrong password gives the plain login message and never repeats the password', async () => {
  await assert.rejects(seedPackages({ base: env.base, password: 'wrong-wrong-wrong', bundle: good('sp8'), log: () => {} }), e => /Login as doctor1 failed\. Run "npm run seed" first/.test(e.message) && !e.message.includes('wrong-wrong'));
});
