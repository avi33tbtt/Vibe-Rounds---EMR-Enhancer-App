'use strict';
// Row U1.5b: plain-words compatibility from the real CCIS command line. No database needed.
// Cases 2 to 5 need a CCIS checkout with market-ecosystem/ and the U1.5b change (CCIS_PATH); they are skipped, with the reason, without it.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { compatStudioCcis } = require('../scripts/studio-ccis-compat');

const CCIS = process.env.CCIS_PATH, SKIP = CCIS ? false : 'CCIS_PATH is not set (a CCIS checkout with market-ecosystem/)';
const ENV = CCIS && path.join(CCIS, 'ccis', 'fixtures', 'ecosystem', 'dm-ckd-acceptance', 'case.envelope.json');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u15b-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('1. bad arguments are refused with no path in the message', async () => {
  for (const [bad, re] of [[{ envelopeFile: undefined }, /are required/], [{ outDir: undefined }, /are required/], [{ ccisPath: undefined }, /^ccisPath is required/], [{ ccisPath: dir }, /^ccis-cli\.js not found/]]) {
    await assert.rejects(compatStudioCcis({ envelopeFile: 'e.json', ccisPath: dir, outDir: dir, ...bad }), e => re.test(e.message) && !e.message.includes(dir) && !e.message.includes('e.json'));
  }
});
test('2. a complete case gives sentences from CCIS and leaves the envelope file unchanged', { skip: SKIP }, async () => {
  const before = fs.readFileSync(ENV);
  const r = await compatStudioCcis({ envelopeFile: ENV, ccisPath: CCIS, outDir: path.join(dir, 'a') });
  assert.ok(Array.isArray(r.sentences) && r.sentences.length > 0);
  assert.ok(r.sentences.every(s => typeof s === 'string' && s.length > 0));
  assert.equal(r.entries[0].kind, 'pathway');
  assert.deepEqual(fs.readFileSync(ENV), before);
});
test('3. a case with kidney results removed says so in words, and the same input gives the same sentences', { skip: SKIP }, async () => {
  const env = JSON.parse(fs.readFileSync(ENV, 'utf8'));
  env.observations = env.observations.filter(o => !/^ckd\.kidney-function\./.test(o.concept.id));
  const file = path.join(dir, 'no-kidney.json'); fs.writeFileSync(file, JSON.stringify(env));
  const a = await compatStudioCcis({ envelopeFile: file, ccisPath: CCIS, outDir: path.join(dir, 'b') });
  const b = await compatStudioCcis({ envelopeFile: file, ccisPath: CCIS, outDir: path.join(dir, 'c') });
  assert.deepEqual(a.sentences, b.sentences);
  assert.ok(a.sentences.some(s => /^This case has no (recorded|usable) .*(egfr|creat)/.test(s) && /(Needs data|indeterminate)/.test(s)), a.sentences.join('\n'));
});
test('4. no sentence repeats a patient value or date from the case', { skip: SKIP }, async () => {
  const env = JSON.parse(fs.readFileSync(ENV, 'utf8'));
  const r = await compatStudioCcis({ envelopeFile: ENV, ccisPath: CCIS, outDir: path.join(dir, 'd') });
  const text = r.sentences.join('\n');
  for (const o of env.observations) for (const v of [o.effective && o.effective.value, o.value && o.value.text].filter(x => typeof x === 'string' && x.length > 5)) assert.ok(!text.includes(v), v);
});
test('5. an old CCIS checkout without the change is named, not guessed at', { skip: SKIP }, async () => {
  const fake = path.join(dir, 'fake'); fs.mkdirSync(fake);
  fs.writeFileSync(path.join(fake, 'ccis-cli.js'), "console.log(JSON.stringify({entries:[],banners:[]}));\n");
  await assert.rejects(compatStudioCcis({ envelopeFile: ENV, ccisPath: fake, outDir: path.join(dir, 'e') }), /older than row U1\.5b/);
});
