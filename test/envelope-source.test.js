'use strict';
// Task D17 (ED-102): the envelope exports the source artefact of imported sets and pathways as x-source on the applied entry. No contract change.
// Pure builder cases 1 to 7; case 8 is the route (needs TEST_DATABASE_URL). Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020');
const { buildEnvelope, EnvelopeError } = require('../envelope');

const C = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'contracts', f), 'utf8'));
const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(C('manifest.schema.json'));
const validate = ajv.compile(C('context-envelope.schema.json'));
const SUM = 'a'.repeat(64), SECRET = 'test-secret-test-secret-test-secret-1234';
const DEF = { title: 'V', fields: [{ id: 'hr', type: 'number', unit: 'bpm' }] };
const SRC = { source_artefact_id: 'dm.core', source_version: '0.2.0', source_checksum: SUM };
const build = (sets, pathways) => buildEnvelope({ caseRow: { id: 1 }, pins: { sets, pathways }, observations: [], exportedAt: new Date('2026-11-23T08:00:00Z'), producerVersion: '1.0.0', refSecret: SECRET });
const set = (o = {}) => ({ id: 1, slug: 'dm-core', version: 1, definition_json: DEF, state: 'active', ...o });
const pw = (o = {}) => ({ id: 1, slug: 'dm-path', version: 1, ...o });

test('1. imported set and pathway pins carry x-source with the three values', () => {
  const { envelope: _e, applied } = build([set(SRC)], [pw({ source_artefact_id: 'dm.path', source_version: '0.1.0', source_checksum: 'b'.repeat(64) })]);
  assert.deepEqual(applied.elements[0]['x-source'], { artefactId: 'dm.core', version: '0.2.0', checksum: SUM });
  assert.deepEqual(applied.pathways[0]['x-source'], { artefactId: 'dm.path', version: '0.1.0', checksum: 'b'.repeat(64) });
});

test('2. built-in or hand-made pins (null columns) have no x-source key; output equals the output without source fields', () => {
  const a = build([set({ source_artefact_id: null, source_version: null, source_checksum: null })], [pw({ source_artefact_id: null, source_version: null, source_checksum: null })]);
  assert.deepEqual(a, build([set()], [pw()])); assert.ok(!JSON.stringify(a).includes('x-source'));
});

test('3. an envelope with x-source validates against the pinned schema', () => {
  const e = build([set(SRC)], [pw(SRC)]); assert.equal(validate(e), true, JSON.stringify(validate.errors));
});

test('4. frozen fixtures 0.1.0, 0.2.0 and 0.3.0 still validate', () => {
  for (const v of ['0.1.0', '0.2.0', '0.3.0']) {
    const f = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'envelope', `envelope-${v}.json`), 'utf8'));
    assert.equal(validate(f), true, v + ' ' + JSON.stringify(validate.errors));
  }
});

test('5. a partial source (id without checksum) is refused', () => {
  assert.throws(() => build([set({ source_artefact_id: 'dm.core', source_version: '0.2.0', source_checksum: null })], []), EnvelopeError);
});

test('6. a bad checksum and a hostile id are refused and nothing is echoed', () => {
  for (const bad of [{ ...SRC, source_checksum: 'A'.repeat(64) }, { ...SRC, source_checksum: 'a'.repeat(63) }, { ...SRC, source_artefact_id: '<img src=x onerror=alert(1)>' }]) {
    assert.throws(() => build([set(bad)], []), e => e instanceof EnvelopeError && !/<img/.test(e.message));
  }
});

test('7. the same slug and version with two different sources is refused, never merged', () => {
  assert.throws(() => build([set({ id: 1, ...SRC }), set({ id: 2, source_artefact_id: 'dm.other', source_version: '0.2.0', source_checksum: SUM })], []), EnvelopeError);
  assert.equal(build([set({ id: 1, ...SRC }), set({ id: 2, ...SRC })], []).applied.elements.length, 1, 'same source twice is one entry');
});

test('8. route: an imported set pin shows x-source in GET /api/cases/:id/context; a built-in pin shows none', { skip: !(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL) && 'needs TEST_DATABASE_URL' }, async () => {
  const { setup, client, reviewers, approveVersion } = require('./helpers');
  const env = await setup({ contextSecret: SECRET, contextNow: () => new Date('2026-11-23T08:00:00.000Z') });
  try {
    const R = await reviewers(env.base), admin = client(env.base); assert.equal((await admin.login('admin1')).status, 200);
    const mk = async slug => {
      const made = await R.doctor.post('/api/element-sets', { slug, kind: 'custom', definition: { title: 'S', fields: [{ id: 'hr', label: 'HR', type: 'number', unit: 'bpm' }] } });
      assert.equal(made.status, 201, JSON.stringify(made.body)); await approveVersion(R, made.body.set.id, 1);
      assert.equal((await admin.post(`/api/element-sets/${made.body.set.id}/versions/1/publish`, {})).status, 200); return made.body.set.id;
    };
    const imported = await mk('src-set'), builtin = await mk('plain-set');
    // fixture only: the source of a version never changes by design (migration 035), so the guard trigger is off for this one update
    await env.pool.query('ALTER TABLE element_set_versions DISABLE TRIGGER USER');
    await env.pool.query('UPDATE element_set_versions SET source_artefact_id = $2, source_version = $3, source_checksum = $4 WHERE element_set_id = $1 AND version = 1', [imported, 'dm.core', '0.2.0', SUM]);
    await env.pool.query('ALTER TABLE element_set_versions ENABLE TRIGGER USER');
    const d = client(env.base); assert.equal((await d.login('doctor1')).status, 200);
    const p = await d.post('/api/patients', { name: 'Test Person', mrn: 'SRC-1', dob: '1971-03-09', sex: 'F' });
    const k = await d.post(`/api/patients/${p.body.patient.id}/cases`, { title: 'Source case' }); const caseId = k.body.case.id;
    for (const id of [imported, builtin]) assert.equal((await d.post(`/api/cases/${caseId}/applied-sets`, { setId: id, version: 1 })).status, 201);
    const r = await d.get(`/api/cases/${caseId}/context`); assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(validate(r.body), true, JSON.stringify(validate.errors));
    const els = (r.body).applied.elements, by = id => els.find(x => x.id === id);
    assert.deepEqual(by('src-set')['x-source'], { artefactId: 'dm.core', version: '0.2.0', checksum: SUM }); assert.ok(!('x-source' in by('plain-set')));
  } finally { await env.close(); }
});
