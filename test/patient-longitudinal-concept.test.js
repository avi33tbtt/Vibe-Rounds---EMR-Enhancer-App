'use strict';
// Task D16a: observation events in /longitudinal and /timeline carry `concept` (ED-99): own concept_key, else the pinned field's concept, else null.
// Real server and PostgreSQL (TEST_DATABASE_URL, a scratch database). Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, client, reviewers, approveVersion } = require('./helpers');
const { projectTimeline } = require('../timeline-projection');

let env, R, admin, seq = 0;
test.before(async () => { env = await setup(); R = await reviewers(env.base); admin = client(env.base); assert.equal((await admin.login('admin1')).status, 200); });
test.after(async () => { await env.close(); });

const as = async u => { const c = client(env.base); assert.equal((await c.login(u)).status, 200); return c; };
const ago = min => new Date(Date.now() - min * 60000).toISOString();
async function publishedSet(fields) {
  const slug = 'lgc-set-' + (++seq), made = await R.doctor.post('/api/element-sets', { slug, kind: 'custom', definition: { title: 'LGC set', fields } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await approveVersion(R, made.body.set.id, 1);
  assert.equal((await admin.post(`/api/element-sets/${made.body.set.id}/versions/1/publish`, {})).status, 200);
  return { id: made.body.set.id, slug };
}
const num = (id, concept) => ({ id, label: id, type: 'number', unit: 'u', ...(concept ? { concept } : {}) });
async function fixture(c, ...sets) {
  const p = await c.post('/api/patients', { name: 'Concept Events ' + (++seq), mrn: 'LC-' + seq, dob: '1975-01-01', sex: 'F' }), pid = p.body.patient.id;
  const k = (await c.post(`/api/patients/${pid}/cases`, { title: 'LGC case' })).body.case.id, pins = [];
  for (const s of sets) { const a = await c.post(`/api/cases/${k}/applied-sets`, { setId: s.id, version: 1 }); assert.equal(a.status, 201, JSON.stringify(a.body)); pins.push(a.body.appliedSet.id); }
  return { pid, k, pins };
}
async function rec(c, k, appliedSetId, fieldKey, value, min = 10) {
  const r = await c.post(`/api/cases/${k}/observations`, { observations: [{ appliedSetId, fieldKey, value, unit: 'u', effectiveAt: ago(min), sourceType: 'clinician' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.observations[0].id;
}
// Observations are immutable; the tests change them as the database owner with triggers off, on one connection.
async function direct(sql, params) { const c = await env.pool.connect(); try { await c.query('SET session_replication_role = replica'); await c.query(sql, params); } finally { await c.query('SET session_replication_role = DEFAULT').catch(() => {}); c.release(); } }
const lg = (c, pid, qs = '') => c.get(`/api/patients/${pid}/longitudinal${qs}`);
const obs = r => r.body.events.filter(e => e.kind === 'observation');

test('1. a field with a concept: its observation event carries that key', async () => {
  const n = await as('nurse1'), s = await publishedSet([num('v', 'lab-a')]), { pid, k, pins } = await fixture(n, s);
  await rec(n, k, pins[0], 'v', 5);
  const r = await lg(n, pid); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(obs(r)[0].concept, 'lab-a');
});

test('2. two sets that share one concept: both events carry the same key', async () => {
  const n = await as('nurse1'), s1 = await publishedSet([num('v', 'lab-b')]), s2 = await publishedSet([num('w', 'lab-b')]), { pid, k, pins } = await fixture(n, s1, s2);
  await rec(n, k, pins[0], 'v', 5, 30); await rec(n, k, pins[1], 'w', 6, 10);
  const r = await lg(n, pid); assert.deepEqual(obs(r).map(e => e.concept), ['lab-b', 'lab-b']);
});

test('3. a field without a concept: concept is null (present, not missing)', async () => {
  const n = await as('nurse1'), s = await publishedSet([num('v')]), { pid, k, pins } = await fixture(n, s);
  await rec(n, k, pins[0], 'v', 5);
  const e = obs(await lg(n, pid))[0]; assert.ok('concept' in e); assert.equal(e.concept, null);
});

test('4. a row with its own concept_key that differs from the field concept: the row key wins; an old row with no key falls back to the field concept', async () => {
  const n = await as('nurse1'), s = await publishedSet([num('v', 'lab-c')]), { pid, k, pins } = await fixture(n, s);
  const id = await rec(n, k, pins[0], 'v', 5);
  await direct('UPDATE observations SET concept_key = $2 WHERE id = $1', [id, 'lab-own']);
  assert.equal(obs(await lg(n, pid))[0].concept, 'lab-own');
  await direct('UPDATE observations SET concept_key = NULL WHERE id = $1', [id]);   // an old row (ED-78)
  assert.equal(obs(await lg(n, pid))[0].concept, 'lab-c');
});

test('5. an event that is not an observation has no concept member', () => {
  const out = projectTimeline([{ kind: 'problem', sourceId: 1, caseId: 1, at: '2026-01-01T00:00:00Z', effectiveAt: null, recordedAt: '2026-01-01T00:00:00Z', status: 'active', label: 'X', concept: 'lab-z' },
    { kind: 'observation', sourceId: 2, caseId: 1, at: '2026-01-02T00:00:00Z', effectiveAt: '2026-01-02T00:00:00Z', recordedAt: '2026-01-02T00:00:00Z', status: 'active', fieldKey: 'v', value: 1, unit: 'u', concept: 'lab-z' }]);
  assert.ok(!('concept' in out.events.find(e => e.kind === 'problem'))); assert.equal(out.events.find(e => e.kind === 'observation').concept, 'lab-z');
});

test('6. a field concept in the pinned definition that is not a plain key gives null, no error', async () => {
  const n = await as('nurse1'), s = await publishedSet([num('v', 'lab-d')]), { pid, k, pins } = await fixture(n, s);
  const id = await rec(n, k, pins[0], 'v', 5);
  await direct('UPDATE observations SET concept_key = NULL WHERE id = $1', [id]);
  await direct(`UPDATE element_set_versions SET definition_json = jsonb_set(definition_json, '{fields,0,concept}', '"BAD <b>key"') WHERE element_set_id = $1`, [s.id]);
  const r = await lg(n, pid); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(obs(r)[0].concept, null);
});

test('7. /timeline carries the same concept for the same row as /longitudinal', async () => {
  const n = await as('nurse1'), s = await publishedSet([num('v', 'lab-e')]), { pid, k, pins } = await fixture(n, s);
  await rec(n, k, pins[0], 'v', 5);
  const t = await n.get(`/api/patients/${pid}/timeline`), l = await lg(n, pid);
  assert.equal(t.status, 200); assert.equal(t.body.events.find(e => e.kind === 'observation').concept, 'lab-e'); assert.equal(obs(l)[0].sourceId, t.body.events.find(e => e.kind === 'observation').sourceId);
});

test('8. an entered-in-error row keeps its concept with includeErrors; value and unit are unchanged', async () => {
  const n = await as('nurse1'), s = await publishedSet([num('v', 'lab-f')]), { pid, k, pins } = await fixture(n, s);
  const id = await rec(n, k, pins[0], 'v', 9);
  const m = await n.post(`/api/observations/${id}/entered-in-error`, { reason: 'Test: wrong patient' }); assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal(obs(await lg(n, pid)).length, 0);
  const e = obs(await lg(n, pid, '?includeErrors=1'))[0]; assert.equal(e.concept, 'lab-f'); assert.equal(e.inError, true); assert.equal(e.unit, 'u'); assert.equal(e.value, 9);
});
