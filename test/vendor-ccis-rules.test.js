'use strict';
// Task D19c: the vendored CCIS rule evaluator (ccis-rules, ccis-rules-bind, ccis-exec, ccis-bind) loads and behaves as pinned.
// Pure: no database, no server. Nothing in the EMR calls these files yet (D20). The pack and context are small synthetic fixtures.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..', 'vendor', 'ccis');
const FILES = ['ccis-rules.js', 'ccis-rules-bind.js', 'ccis-exec.js', 'ccis-bind.js'];
const load = f => import(pathToFileURL(path.join(root, f)).href);

const I = id => ({ ref: 'input', id });
const PACK = {
  manifest: { id: 'demo.dq', version: '0.1.0', type: 'rule-pack' }, class: 'data-quality',
  inputs: [{ id: 'crea', concept: 'creatinine', read: 'count' }, { id: 't1', concept: 'sample-time', read: 'latest' }, { id: 't2', concept: 'result-time', read: 'latest' }, { id: 'series', concept: 'creatinine', read: 'all' }],
  parameters: [{ id: 'window', label: 'Window', kind: 'interval', units: ['min'], enabledByDefault: false }],
  rules: [
    { id: 'missing', kind: 'missing', severity: 'info', when: { op: 'not', args: [{ op: 'is-present', args: [I('crea')] }] }, message: { template: 'No record found for {concept}.' } },
    { id: 'gap', kind: 'interval-documentation', severity: 'info', when: { op: 'gt', args: [{ op: 'time-diff', args: [I('t1'), I('t2')] }, { ref: 'parameter', id: 'window' }] }, message: { template: 'Gap longer than {parameter}.' } },
  ],
};
const inst = (ms, ref) => ({ state: 'present', value: { t: 'instant', ms }, refs: [ref] });
const BOUND = { crea: { state: 'present', value: { t: 'number', v: 1, unit: '1' }, refs: ['c1'] }, t1: inst(0, 'r1'), t2: inst(3600000, 'r2') };
const win = v => ({ window: { enabled: true, value: { t: 'number', v, unit: 'min' } } });
const AS = '2026-11-28T10:00:00Z';
const run = (over = {}) => load('ccis-rules.js').then(m => m.evaluateRulePack({ pack: PACK, bound: BOUND, asOf: AS, ...over }));
const T = v => ({ value: v, zone: 'stated' });
const obs = (id, code, system = 'local') => ({ id, concept: { id: 'demo.field', codes: [{ system, code, verification: 'unverified' }] }, kind: 'datetime', value: T('2026-11-28T08:00Z'), effective: T('2026-11-28T08:00Z'), recorded: T('2026-11-28T08:00Z'), status: 'final' });

test('1. every relative import in the four new files stays inside vendor/ccis; the only bare import is node:crypto', () => {
  for (const f of FILES) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of s.matchAll(/^(?:import|export)\b[^;'"]*?\bfrom\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]/gm)) {
      const spec = m[1] || m[2];
      if (spec.startsWith('.')) assert.ok(fs.existsSync(path.resolve(root, path.dirname(f), spec)), f + ' imports missing ' + spec);
      else assert.equal(spec, 'node:crypto', f + ' imports ' + spec);
    }
  }
});

test('2. the four files load through import() and export the evaluator and the binder', async () => {
  for (const f of FILES) assert.ok(Object.keys(await load(f)).length > 0, f);
  assert.equal(typeof (await load('ccis-rules.js')).evaluateRulePack, 'function');
  assert.equal(typeof (await load('ccis-rules-bind.js')).bindRuleInputs, 'function');
});

test('3. an enabled parameter: the gap rule fires; the prompt holds record ids, never values', async () => {
  const r = await run({ parameters: win(30) });
  assert.equal(r.ok, true);
  assert.deepEqual(r.prompts.map(p => p.ruleId), ['demo.dq.gap']);
  assert.deepEqual(r.prompts[0].recordRefs, ['r1', 'r2']); assert.equal(r.prompts[0].asOf, AS);
  assert.ok(!JSON.stringify(r.prompts).includes('3600000'), 'no value in a prompt');
});

test('4. a disabled or missing parameter is not evaluated (never read as false); a wide window does not fire', async () => {
  const off = await run();
  assert.equal(off.ok, true); assert.equal(off.prompts.length, 0); assert.ok(off.notEvaluated.includes('gap'));
  const wide = await run({ parameters: win(120) });
  assert.equal(wide.prompts.length, 0); assert.ok(!wide.notEvaluated.includes('gap'));
});

test('5. the binder matches by local concept code only, sorts refs, and leaves read all to the evaluator', async () => {
  const { bindRuleInputs } = await load('ccis-rules-bind.js');
  const r = bindRuleInputs({ pack: PACK, context: { contextForm: 'ccis-context/1', observations: [obs('b', 'creatinine'), obs('a', 'creatinine'), obs('x', 'creatinine', 'other-system'), obs('y', 'result-time')] } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.bound.crea, { state: 'present', value: { t: 'number', v: 2, unit: '1' }, refs: ['a', 'b'] });
  assert.deepEqual(r.bound.t1, { state: 'absent', refs: [] });
  assert.equal(r.bound.t2.state, 'present'); assert.ok(!('series' in r.bound));
  assert.equal(bindRuleInputs({ pack: PACK, context: { contextForm: 'nope', observations: [] } }).ok, false);
});

test('6. a wrong expected checksum is refused and nothing is evaluated', async () => {
  const good = await run({ parameters: win(30) });
  assert.match(good.packChecksum, /^sha256:[0-9a-f]{64}$/);
  const bad = await run({ parameters: win(30), expectedChecksum: 'sha256:' + '0'.repeat(64) });
  assert.equal(bad.ok, false); assert.ok(!('prompts' in bad));
  assert.equal((await run({ parameters: win(30), expectedChecksum: good.packChecksum })).ok, true);
});

test('7. same input twice gives the same output; asOf is the only time source and a bad one is refused', async () => {
  assert.deepEqual(await run({ parameters: win(30) }), await run({ parameters: win(30) }));
  assert.equal((await run({ asOf: 'yesterday' })).ok, false);
  assert.equal((await run({ asOf: undefined })).ok, false);
});

test('8. with CCIS_DIR set, the four copies equal the CCIS files byte for byte', { skip: !process.env.CCIS_DIR }, () => {
  for (const f of FILES) assert.ok(fs.readFileSync(path.join(process.env.CCIS_DIR, f)).equals(fs.readFileSync(path.join(root, f))), 'differs from CCIS: ' + f);
});
