'use strict';
// Row U1.6: the result status words. One CCIS file, a byte copy here, one generated page module, one reader (ccisValue).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');
const { build } = require('../scripts/sync-status-words');

const root = path.join(__dirname, '..');
const copy = path.join(root, 'shared', 'ccis-status-words.json');
const src = JSON.parse(fs.readFileSync(path.join(root, 'shared', 'SOURCE.json'), 'utf8'));
const data = JSON.parse(fs.readFileSync(copy, 'utf8'));

test('1. the copy matches the hash in shared/SOURCE.json', () => {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(copy)).digest('hex'), src.sha256);
  assert.equal(data.form, 'ccis-status-words/1');
  assert.equal(data.statuses.length, 7);
});

test('2. with CCIS_PATH set, the copy is byte-equal to the CCIS file', { skip: !process.env.CCIS_PATH && 'CCIS_PATH not set' }, () => {
  assert.ok(fs.readFileSync(copy).equals(fs.readFileSync(path.join(process.env.CCIS_PATH, 'ccis-status-words.json'))));
});

test('3. modules/81-status-words.js is exactly what the sync script builds (never hand-edited)', () => {
  assert.equal(fs.readFileSync(path.join(root, 'modules', '81-status-words.js'), 'utf8'), build());
});

test('4. the labels are written once in this repo: the panel module repeats none of them', () => {
  const panel = fs.readFileSync(path.join(root, 'modules', '82-insights.js'), 'utf8');
  for (const s of data.statuses) { assert.equal(panel.includes(s.label), false, s.label); assert.equal(panel.includes(s.line), false, s.line); }
  assert.equal(/Not enabled/.test(panel), false, 'the old wording is gone');
});

test('5. in the page, every listed state shows the shared label; the setting-off state names its parameters', async () => {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; } });
  await new Promise((r) => setTimeout(r, 100));
  const w = dom.window;
  for (const s of data.statuses.filter((x) => x.state !== null && x.state !== 'parameter-not-enabled')) assert.equal(w.eval(`ccisValue({ state: ${JSON.stringify(s.state)} })`), s.label, s.id);
  assert.equal(w.eval(`ccisValue({ state: 'parameter-not-enabled' })`), 'Setting off');
  assert.equal(w.eval(`ccisValue({ state: 'parameter-not-enabled', dependsOnParameters: ['a', 'b'] })`), 'Setting off (needs a local setting: a, b)');
  assert.equal(w.eval('Object.isFrozen(CCIS_STATUS)'), true);
  assert.equal(w.eval(`ccisStatusOf('nobody-listed')`), undefined);
});

test('6. the words are the ones the CCIS clinician screen shows', { skip: !process.env.CCIS_PATH && 'CCIS_PATH not set' }, async () => {
  const { STATUSES } = await import(path.join(process.env.CCIS_PATH, 'ccis-status-words.js'));
  assert.deepEqual(JSON.parse(JSON.stringify(STATUSES)), data.statuses);
});
