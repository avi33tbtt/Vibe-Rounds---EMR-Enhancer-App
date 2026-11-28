'use strict';
// Task D15a: GET /api/patients/:id/longitudinal reads the `contexts` of each pin's pathway version (D15 context-map, ED-96 to ED-98).
// Real server and PostgreSQL. Packages go through the real import, review, publish and apply routes. Matrix test: safety-routes.test.js.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client, reviewers } = require('./helpers');

let env, C, R, n = 0;
test.before(async () => { env = await setup(); C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); R = await reviewers(env.base); });
test.after(async () => { await env.close(); });

const as = async u => { const c = client(env.base); assert.equal((await c.login(u)).status, 200); return c; };
const art = doc => ({ checksum: C.checksumOf(C.canonicalize(doc).text), document: doc });
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }, { key: 'note-text', display: 'Note' }] };
const el = (id, name, concept, fid) => ({ manifest: man(id, 'contextual-element', name), intent: { purpose: 'Record information.' }, provenance: { origin: 'x', basis: 'Synthetic basis.' },
  fields: [{ key: 'f', label: 'Field ' + name, type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc(concept), 'x-emrFieldId': fid }] });
const pw = (id, name, ids, contexts) => ({ manifest: man(id, 'pathway', name), scope: 'Scope.', elements: ids.map(i => ({ id: i, type: 'contextual-element', range: '0.1.0' })), stages: [],
  entryForm: { sections: [{ id: 'main', label: 'Main', items: ids.map(i => ({ kind: 'element', element: i })) }] }, contexts });
async function publishSet(d, setId) {
  assert.equal((await d.post(`/api/element-sets/${setId}/versions/1/submit`, {})).status, 200);
  for (const inf of [R.inf1, R.inf2]) { const a = await inf.post(`/api/element-sets/${setId}/versions/1/approve`, { reason: 'Test approval' }); if (a.body.status === 'reviewed') break; }
  assert.equal((await (await as('admin1')).post(`/api/element-sets/${setId}/versions/1/publish`, {})).status, 200);
}
// A published package pathway. `elementIds` are artefact ids (the set slug is the id with dots turned to hyphens); `ctxOf(ids)` gives the contexts.
// The built-in slugs are not reused across tests: each set is made once per file, so a tag is used once.
async function pkgPathway(tag, elementIds, ctxOf) {
  const d = await as('doctor1'), ids = elementIds.map(i => i.replace('@', tag + '.')), els = ids.map((id, i) => el(id, 'E' + i, i === 0 ? 'pulse-rate' : 'note-text', id.replace(/[^a-z0-9]/g, '_') + '_f'));
  const r = await d.post('/api/import/packages', { format: 'ccis-package-bundle/1', artefacts: [TERMS, ...els, pw(tag + '.path', tag + ' Path', ids, ctxOf(ids))].map(art) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const setIds = {};
  for (const p of r.body.import.proposals.filter(x => x.kind === 'set')) { const a = await d.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: 1 }); assert.equal(a.status, 200, JSON.stringify(a.body)); await publishSet(d, a.body.setId); setIds[p.slug] = a.body.setId; }
  const pp = r.body.import.proposals.find(x => x.kind === 'pathway'), a = await d.post(`/api/import/package-proposals/${pp.id}/accept-pathway`, { rowVersion: 1 });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal((await (await as('admin1')).post(`/api/pathways/${a.body.pathwayId}/versions/1/publish`, {})).status, 200);
  return { pathwayId: a.body.pathwayId, slug: tag + '-path', ids, fields: els.map(e => e.fields[0]['x-emrFieldId']) };
}
async function newCase(c) {
  const p = await c.post('/api/patients', { name: 'Pathway Longitudinal ' + (++n), mrn: 'PL-' + n, dob: '1970-01-01', sex: 'F' }); assert.equal(p.status, 201);
  const k = await c.post(`/api/patients/${p.body.patient.id}/cases`, { title: 'PL case' }); assert.equal(k.status, 201, JSON.stringify(k.body)); return { pid: p.body.patient.id, k: k.body.case.id };
}
const apply = async (c, k, P) => { const r = await c.post(`/api/cases/${k}/applied-pathways`, { pathwayId: P.pathwayId, version: 1 }); assert.equal(r.status, 201, JSON.stringify(r.body)); };
const pinOf = async (k, slug) => (await env.pool.query(`SELECT a.id FROM case_applied_sets a JOIN element_sets s ON s.id = a.element_set_id WHERE a.case_id = $1 AND s.slug = $2`, [k, slug])).rows[0].id;
const record = async (c, k, slug, field, value) => {
  const r = await c.post(`/api/cases/${k}/observations`, { observations: [{ appliedSetId: await pinOf(k, slug), fieldKey: field, value, unit: '/min', effectiveAt: new Date(Date.now() - 600000).toISOString(), sourceType: 'clinician' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
};
const lg = (c, pid, qs = '') => c.get(`/api/patients/${pid}/longitudinal${qs}`);
const BUILTIN = ['diabetes', 'ckd', 'hypertension'];
const slugOf = id => id.replace(/\./g, '-');

test('1. a package context places the set: ?context=renal returns the value with reason pathway:<slug>/renal, and available lists it with its label', async () => {
  const d = await as('doctor1'), P = await pkgPathway('lp1', ['@a', '@b'], ids => [{ id: 'renal', label: 'Renal care', elements: [ids[0]] }]), { pid, k } = await newCase(d);
  await apply(d, k, P); await record(d, k, slugOf(P.ids[0]), P.fields[0], 71);
  const r = await lg(d, pid, '?context=renal'); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.events.length, 1); assert.deepEqual(r.body.events[0].contexts.map(c => c.key), ['renal']);
  assert.deepEqual(r.body.events[0].contexts[0].reasons, ['pathway:lp1-path/renal']);
  assert.deepEqual(r.body.available.find(a => a.key === 'renal'), { key: 'renal', label: 'Renal care' });
  assert.equal(r.body.counts.renal, 1);
});

test('2. a set whose slug is in a built-in list but in no pathway context stays unmapped (ED-97: the pathway places it, not the built-in list)', async () => {
  const d = await as('doctor1'), P = await pkgPathway('lp2', ['dm_ctx', '@b'], ids => [{ id: 'other', label: 'Other', elements: [ids[1]] }]), { pid, k } = await newCase(d);
  await apply(d, k, P); await record(d, k, 'dm_ctx', P.fields[0], 8);
  const r = await lg(d, pid); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.events[0].scope, 'unmapped'); assert.deepEqual(r.body.events[0].contexts, []);
  assert.equal(r.body.counts.diabetes, 0); assert.equal(r.body.counts.unmapped, 1);
});

test('3. a plain pin and a hand-made pathway pin (contexts null) keep the built-in output; available is the built-in list', async () => {
  const d = await as('doctor1'), { pid, k } = await newCase(d), when = new Date(Date.now() - 600000).toISOString();
  const handSet = async (slug, field) => {
    const s = await d.post('/api/element-sets', { slug, kind: 'custom', definition: { title: slug, fields: [{ id: field, label: field, type: 'number', unit: 'u' }] } }); assert.equal(s.status, 201, JSON.stringify(s.body));
    await publishSet(d, s.body.set.id); return s.body.set.id;
  };
  const ckd = await handSet('ckd_ctx', 'creat'), htn = await handSet('htn_ctx', 'sbp');
  const plain = await d.post(`/api/cases/${k}/applied-sets`, { setId: ckd, version: 1 }); assert.equal(plain.status, 201, JSON.stringify(plain.body));
  const hp = await d.post('/api/pathways', { slug: 'pw_dm_ckd_htn', title: 'Hand path', description: 'Synthetic', steps: [{ setId: htn, version: 1 }] }); assert.equal(hp.status, 201, JSON.stringify(hp.body));
  assert.equal((await (await as('admin1')).post(`/api/pathways/${hp.body.pathway.id}/versions/1/publish`, {})).status, 200);
  await apply(d, k, { pathwayId: hp.body.pathway.id });
  const put = async (appliedSetId, fieldKey, value) => assert.equal((await d.post(`/api/cases/${k}/observations`, { observations: [{ appliedSetId, fieldKey, value, unit: 'u', effectiveAt: when, sourceType: 'clinician' }] })).status, 201);
  await put(plain.body.appliedSet.id, 'creat', 2); await put(await pinOf(k, 'htn_ctx'), 'sbp', 120);
  const r = await lg(d, pid); assert.equal(r.status, 200, JSON.stringify(r.body));
  const reasons = key => r.body.events.find(e => e.contexts.some(c => c.key === key)).contexts.find(c => c.key === key).reasons;
  assert.deepEqual(reasons('ckd'), ['set:ckd_ctx']); assert.deepEqual(reasons('hypertension'), ['set:htn_ctx', 'pathway:pw_dm_ckd_htn']);
  assert.deepEqual(r.body.available.map(x => x.key), BUILTIN);
});

test('4. another patient\'s package context is not in this patient\'s available, counts or events', async () => {
  const d = await as('doctor1'), P = await pkgPathway('lp4', ['@a', '@b'], ids => [{ id: 'mine', label: 'Mine', elements: [ids[0]] }]), A = await newCase(d), B = await newCase(d);
  await apply(d, A.k, P); await record(d, A.k, slugOf(P.ids[0]), P.fields[0], 60);
  const r = await lg(d, B.pid); assert.equal(r.status, 200);
  assert.deepEqual(r.body.available.map(x => x.key), BUILTIN); assert.equal(r.body.counts.mine, undefined); assert.equal(r.body.events.length, 0);
  assert.equal((await lg(d, B.pid, '?context=mine')).status, 400);
});

test('5. a withdrawn pathway pin: its context is not in available', async () => {
  const d = await as('doctor1'), P = await pkgPathway('lp5', ['@a', '@b'], ids => [{ id: 'gone', label: 'Gone', elements: [ids[0]] }]), { pid, k } = await newCase(d);
  await apply(d, k, P); assert.ok((await lg(d, pid)).body.available.some(x => x.key === 'gone'));
  for (const id of P.ids) assert.equal((await d.post(`/api/cases/${k}/applied-sets/${await pinOf(k, slugOf(id))}/withdraw`, {})).status, 200);
  assert.ok(!(await lg(d, pid)).body.available.some(x => x.key === 'gone'));
});

test('6. an unknown key is 400 with the key list; a package key is accepted; an unknown patient with a bad key is 404', async () => {
  const d = await as('doctor1'), P = await pkgPathway('lp6', ['@a', '@b'], ids => [{ id: 'known', label: 'Known', elements: [ids[0]] }]), { pid, k } = await newCase(d);
  await apply(d, k, P);
  const bad = await lg(d, pid, '?context=nope'); assert.equal(bad.status, 400); assert.match(bad.body.message, /diabetes, ckd, hypertension, known/);
  assert.equal((await lg(d, pid, '?context=known')).status, 200);
  assert.equal((await lg(d, pid, '?context=known,known')).status, 400);
  assert.equal((await lg(d, 999999, '?context=nope')).status, 404);
});

test('7. 60 contexts in one pathway: at most 20 count for that pin; across pathways at most 50 package keys', async () => {
  const d = await as('doctor1'), many = (pre, count) => ids => Array.from({ length: count }, (_, i) => ({ id: pre + String(i).padStart(2, '0'), label: 'C' + i, elements: [ids[0]] }));
  const A = await pkgPathway('lp7a', ['@a', '@b'], many('ca', 60)), { pid, k } = await newCase(d);
  await apply(d, k, A); await record(d, k, slugOf(A.ids[0]), A.fields[0], 55);
  const one = await lg(d, pid); assert.equal(one.status, 200, JSON.stringify(one.body));
  assert.equal(one.body.available.filter(x => !BUILTIN.includes(x.key)).length, 20);
  assert.equal(one.body.events[0].contexts.length, 20); assert.equal((await lg(d, pid, '?context=ca59')).status, 400);
  for (const pre of ['cb', 'cc']) await apply(d, k, await pkgPathway('lp7' + pre, ['@a', '@b'], many(pre, 20)));
  const all = await lg(d, pid); assert.equal(all.status, 200);
  assert.equal(all.body.available.filter(x => !BUILTIN.includes(x.key)).length, 50);
});

test('8. counts for a package key match the events in the overall view; the audit row holds keys and counts, no values', async () => {
  const d = await as('doctor1'), P = await pkgPathway('lp8', ['@a', '@b'], ids => [{ id: 'tally', label: 'Tally', elements: [ids[0]] }]), { pid, k } = await newCase(d);
  await apply(d, k, P); await record(d, k, slugOf(P.ids[0]), P.fields[0], 4242);
  const all = await lg(d, pid), flt = await lg(d, pid, '?context=tally');
  assert.equal(all.body.counts.tally, all.body.events.filter(e => e.contexts.some(c => c.key === 'tally')).length); assert.equal(flt.body.total, all.body.counts.tally);
  const row = (await env.pool.query(`SELECT detail FROM audit_log WHERE action = 'patient.longitudinal_view' AND entity_id = $1 ORDER BY id DESC LIMIT 1`, [String(pid)])).rows[0];
  const text = JSON.stringify(row.detail || row); assert.match(text, /tally/); assert.ok(!text.includes('4242'));
});
