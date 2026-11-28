'use strict';
// Task D20: the pure rule runner (rule-run.js). No database, no server. Small synthetic envelope and packs.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { runRulePacks, toContext } = require('../rule-run');

const AS = '2026-11-29T10:00:00Z';
const I = id => ({ ref: 'input', id });
const T = v => ({ value: v, zone: 'stated' });
const man = id => ({ id, version: '0.1.0', type: 'rule-pack' });
const mk = (id, over = {}) => ({ manifest: man(id), class: 'data-quality',
  inputs: [{ id: 'crea', concept: 'creatinine', read: 'count' }, { id: 't1', concept: 'sample-time', read: 'latest' }, { id: 't2', concept: 'result-time', read: 'latest' }],
  parameters: [{ id: 'window', label: 'Window', kind: 'interval', units: ['min'], enabledByDefault: false }],
  rules: [
    { id: 'missing', kind: 'missing', severity: 'info', when: { op: 'not', args: [{ op: 'is-present', args: [I('crea')] }] }, message: { template: 'No record found for {concept}.' } },
    { id: 'seen', kind: 'documented', severity: 'info', when: { op: 'is-present', args: [I('crea')] }, message: { template: 'Records found for {concept}: {count}.' } },
    { id: 'gap', kind: 'interval-documentation', severity: 'info', when: { op: 'gt', args: [{ op: 'time-diff', args: [I('t1'), I('t2')] }, { ref: 'parameter', id: 'window' }] }, message: { template: 'Gap longer than {parameter}.' } },
  ], ...over });
const ob = (n, cid, kind = 'quantity', extra = {}) => ({ id: 'ob-' + n, concept: { id: cid, codes: [] }, kind, ...(kind === 'datetime' ? { value: T('2026-11-28T08:00Z') } : { value: 2.5, unit: 'mg' }),
  effective: T('2026-11-28T08:00Z'), recorded: T('2026-11-28T08:00Z'), status: 'final', ...extra });
const ENV = () => ({ envelope: { version: '0.1.0' }, observations: [ob(1, 's.crea'), ob(2, 's.crea'), ob(3, 's.t1', 'datetime'), ob(4, 's.t2', 'datetime')] });
const MAP = { 's.crea': 'creatinine', 's.t1': 'sample-time', 's.t2': 'result-time' };
const run = (over = {}) => runRulePacks({ envelope: ENV(), conceptByConceptId: MAP, packs: [{ id: 'p', pack: mk('demo.p') }], asOf: AS, ...over });
const R0 = async over => (await run(over)).results[0];

test('1. adapter: local codes are added by concept id to a copy; the envelope is not changed; a non-plain key gets no code', () => {
  const env = ENV(), before = JSON.stringify(env), c = toContext(env, { ...MAP, 's.bad': 'Bad Key!', 's.num': 7 });
  assert.equal(c.contextForm, 'ccis-context/1'); assert.equal(JSON.stringify(env), before); assert.equal('contextForm' in env, false);
  assert.deepEqual(c.observations[0].concept.codes, [{ system: 'local', code: 'creatinine' }]);
  const odd = toContext({ observations: [ob(1, 's.bad'), ob(2, 's.num'), ob(3, 's.none')] }, { 's.bad': 'Bad Key!', 's.num': 7 });
  assert.deepEqual(odd.observations.map(o => o.concept.codes), [[], [], []]);
  assert.deepEqual(toContext(null, null).observations, []);
});

test('2. a rule that needs a parameter is never evaluated (every parameter is disabled), even with a long gap', async () => {
  const r = await R0();
  assert.equal(r.ok, true); assert.ok(r.notEvaluated.includes('gap')); assert.ok(!r.prompts.some(p => p.ruleId.endsWith('.gap')));
});

test('3. two packs come back sorted by id; one refusing pack (wrong checksum) does not stop the other', async () => {
  const bad = { id: 'a', checksum: 'f'.repeat(64), pack: mk('demo.a') }, good = { id: 'b', pack: mk('demo.b') };
  const { results } = await run({ packs: [good, bad] });
  assert.deepEqual(results.map(x => x.packId), ['a', 'b']);
  assert.equal(results[0].ok, false); assert.equal(typeof results[0].refusal, 'string'); assert.deepEqual(results[0].prompts, []);
  assert.equal(results[1].ok, true); assert.ok(results[1].prompts.length > 0);
});

test('4. a quantity record is counted but its value is never read: no prompt carries it, and the gap rule on other records stays unevaluated', async () => {
  const r = await R0();
  assert.deepEqual(r.prompts.map(p => p.ruleId), ['demo.p.seen']);
  assert.ok(!JSON.stringify(r.prompts).includes('2.5') && !JSON.stringify(r.prompts).includes('mg'));
});

test('5. a prompt holds the rule id, the pack version and checksum, and record refs; no value text', async () => {
  const p = (await R0()).prompts[0];
  assert.equal(p.ruleId, 'demo.p.seen'); assert.equal(p.packVersion, '0.1.0'); assert.match(p.packChecksum, /^sha256:[0-9a-f]{64}$/); assert.deepEqual(p.recordRefs, ['ob-1', 'ob-2']); assert.equal(p.asOf, AS);
  assert.deepEqual(Object.keys(p).sort(), ['asOf', 'kind', 'message', 'packChecksum', 'packVersion', 'recordRefs', 'ruleId', 'severity']);
});

test('6. no record for a concept: it is absent (the missing rule may fire with no refs); the gap rule stays unevaluated, never false', async () => {
  const r = await R0({ envelope: { observations: [] } });
  assert.equal(r.ok, true); assert.deepEqual(r.prompts.map(p => p.ruleId), ['demo.p.missing']); assert.deepEqual(r.prompts[0].recordRefs, []); assert.ok(r.notEvaluated.includes('gap'));
});

test('7. hostile text: a __proto__ concept id and a markup message are plain data; nothing is polluted or run', async () => {
  const map = JSON.parse('{"__proto__":"creatinine"}'), env = { observations: [ob(1, '__proto__')] };
  const pk = mk('demo.h'); pk.rules[1].message = { template: '<img src=x onerror=alert(1)> {concept}' };
  const r = (await runRulePacks({ envelope: env, conceptByConceptId: map, packs: [{ id: 'h', pack: pk }], asOf: AS })).results[0];
  assert.equal(r.ok, true); assert.equal(({}).creatinine, undefined); assert.equal(Object.getPrototypeOf(toContext(env, map)), Object.prototype);
  assert.equal(r.prompts[0].message, '<img src=x onerror=alert(1)> creatinine');
});

test('8. the same inputs give the same bytes twice; a missing or bad asOf is a refusal, not a throw', async () => {
  assert.equal(JSON.stringify(await run()), JSON.stringify(await run()));
  const r = await R0({ asOf: 'yesterday' }); assert.equal(r.ok, false); assert.equal(typeof r.refusal, 'string');
});
