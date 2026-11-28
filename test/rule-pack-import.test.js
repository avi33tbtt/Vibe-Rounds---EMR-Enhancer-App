'use strict';
// Task D19: package bundle -> data-quality rule pack proposals and blockers. Pure: no database, no server.
// The fixture is a small hand-written synthetic pack that passes all eight layers of the vendored CCIS validator. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { parseRulePacks, RulePackImportError, LIMITS } = require('../rule-pack-import');

let C;
test.before(async () => { C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); });
const sum = doc => C.checksumOf(C.canonicalize(doc).text);
const art = doc => ({ checksum: sum(doc), document: doc });
const clone = x => JSON.parse(JSON.stringify(x));
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const T = (id, expect, enables) => ({ id, rule: 'gapRule', fixture: 'gap-' + id, synthetic: true, enables: enables.map(parameter => ({ parameter, testOnly: true })), expect });

const PATHWAY = { manifest: man('t.pathway', 'pathway', 'Synthetic pathway') };
const PACK = {
  manifest: man('t.dq-pack', 'rule-pack', 'Synthetic data-quality pack'), class: 'data-quality',
  scope: { pathways: [{ id: 't.pathway', type: 'pathway', version: '0.1.0' }] },
  inputs: [{ id: 'recA', concept: 'pulse-rate', read: 'latest' }, { id: 'recB', concept: 'pulse-rate', read: 'latest' }],
  parameters: [{ id: 'gap', label: 'Longest gap between records', kind: 'interval', units: ['d'], enabledByDefault: false, suppliedBy: 'Local clinician' }],
  rules: [{ id: 'gapRule', kind: 'stale', severity: 'info', message: { template: 'The {concept} records are further apart than {parameter}.' },
    when: { op: 'gt', args: [{ op: 'time-diff', args: [{ ref: 'input', id: 'recA' }, { ref: 'input', id: 'recB' }] }, { ref: 'parameter', id: 'gap' }] } }],
  tests: [T('fires', 'fires', ['gap']), T('quiet', 'does-not-fire', ['gap']), T('off', 'not-evaluated', []), T('na', 'not-evaluated', ['gap'])],
  provenance: { origin: 'Synthetic', basis: 'Synthetic basis for tests.' }, sourceNote: 'Synthetic demo content.',
  governance: { author: 'Author One', reviewers: [{ name: 'Reviewer Two', version: '0.1.0', date: '2026-11-01' }] },
};
const bundle = (...docs) => ({ format: 'ccis-package-bundle/1', artefacts: docs.map(art) });
const codes = r => r.blockers.map(b => b.code);
const mutated = f => { const d = clone(PACK); f(d); return d; };

test('1. a valid pack gives a proposal with a bare-hex source, and the other artefact is ignored and counted', async () => {
  const r = await parseRulePacks(bundle(PATHWAY, PACK));
  assert.equal(r.ok, true, JSON.stringify(r.blockers));
  assert.equal(r.packs.length, 1);
  const p = r.packs[0];
  assert.equal(p.slug, 't-dq-pack'); assert.equal(p.class, 'data-quality'); assert.equal(p.ruleCount, 1); assert.equal(p.ready, true);
  assert.deepEqual(p.scope, ['t.pathway']);
  assert.deepEqual(p.inputs, [{ id: 'recA', concept: 'pulse-rate' }, { id: 'recB', concept: 'pulse-rate' }]);
  assert.deepEqual(p.parameters, [{ id: 'gap', kind: 'interval' }]);
  assert.deepEqual(p.source, { artefactId: 't.dq-pack', version: '0.1.0', checksum: sum(PACK).slice(7) });
  assert.match(p.source.checksum, /^[0-9a-f]{64}$/); assert.match(r.bundleHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(p.pack, PACK);
  assert.deepEqual(r.counts, { artefacts: 2, verified: 2, packs: 1, ready: 1, ignored: 1, blockers: 0 });
});

test('2. a wrong checksum is a blocker and the pack is not read', async () => {
  const b = bundle(PATHWAY, PACK); b.artefacts[1].document.sourceNote = 'Changed after the checksum was made.';
  const r = await parseRulePacks(b);
  assert.equal(r.ok, false); assert.deepEqual(codes(r), ['checksum-mismatch']); assert.equal(r.packs.length, 0);
});

test('3. a validator failure becomes a layer blocker with rule ids and paths only', async () => {
  const r = await parseRulePacks(bundle(PATHWAY, mutated(d => { delete d.rules; })));
  assert.equal(r.ok, false); assert.equal(r.packs[0].ready, false);
  assert.ok(codes(r).includes('validator-structural'), JSON.stringify(codes(r)));
  assert.match(r.blockers.find(b => b.code === 'validator-structural').message, /CCIS-V\d-\d{3}@/);
});

test('4. a clinical-prompt pack is refused (ED-6)', async () => {
  const r = await parseRulePacks(bundle(PATHWAY, mutated(d => { d.class = 'clinical-prompt'; d.governance.owner = 'Owner Three'; })));
  assert.equal(r.ok, false); assert.ok(codes(r).includes('class-not-allowed'));
  assert.equal(r.packs[0].ready, false);
});

test('5. a parameter that is enabled by default is refused', async () => {
  const r = await parseRulePacks(bundle(PATHWAY, mutated(d => { d.parameters[0].enabledByDefault = true; })));
  assert.equal(r.ok, false); assert.ok(codes(r).includes('parameter-enabled'));
  assert.equal(r.blockers.find(b => b.code === 'parameter-enabled').path, '/parameters/0/enabledByDefault');
});

test('6. a reviewer who is the author is refused', async () => {
  const r = await parseRulePacks(bundle(PATHWAY, mutated(d => { d.governance.reviewers[0].name = '  author   ONE '; })));
  assert.equal(r.ok, false); assert.ok(codes(r).includes('same-person'));
});

test('7. hostile message text is refused and never echoed', async () => {
  const hostile = '<img src=x onerror=alert(1)> see javascript:evil';
  const r = await parseRulePacks(bundle(PATHWAY, mutated(d => { d.rules[0].message.template = hostile; d.sourceNote = 'Go to https://evil.example now'; })));
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('text-not-plain'));
  const out = JSON.stringify(r.blockers);
  for (const bit of ['onerror', '<img', 'javascript', 'evil']) assert.ok(!out.includes(bit), bit);
});

test('8. a bundle with no rule pack is not ok, wrong formats and more than 20 packs are refused', async () => {
  const none = await parseRulePacks(bundle(PATHWAY));
  assert.equal(none.ok, false); assert.equal(none.counts.ignored, 1); assert.equal(none.packs.length, 0);
  await assert.rejects(parseRulePacks({ format: 'other', artefacts: [] }), RulePackImportError);
  const many = Array.from({ length: LIMITS.packs + 1 }, (_, i) => mutated(d => { d.manifest.id = 't.dq-pack-' + String.fromCharCode(97 + i); }));
  await assert.rejects(parseRulePacks(bundle(PATHWAY, ...many)), /21 rule packs; at most 20/);
});
