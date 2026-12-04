'use strict';
// Row U4.2c1: the built-in sample package. No database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sampleBundle, sampleInfo } = require('../sample-package');
const { parsePackage } = require('../package-import');

const root = path.join(__dirname, '..');
const bytes = (...p) => fs.readFileSync(path.join(root, ...p));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const src = JSON.parse(bytes('shared', 'SAMPLE-SOURCE.json'));

test('1. the copy equals the Studio fixture byte for byte', () => {
  assert.ok(bytes('shared', 'sample-package.json').equals(bytes('test', 'fixtures', 'studio', 'dm-ckd-package-bundle.json')));
});

test('2. the hash in SAMPLE-SOURCE.json and in the fixture manifest match the file', () => {
  const h = sha(bytes('shared', 'sample-package.json'));
  assert.equal(src.sha256, h);
  assert.equal(JSON.parse(bytes('test', 'fixtures', 'studio', 'MANIFEST.json')).sha256, h);
});

test('3. the label and info are present, and info is a copy', () => {
  const i = sampleInfo();
  assert.equal(i.label, 'Sample data, synthetic');
  assert.equal(i.ready, 10);
  assert.deepEqual(i.pathways, ['ckd', 'dm', 'dm-ckd']);
  i.pathways.push('x');
  assert.deepEqual(sampleInfo().pathways, ['ckd', 'dm', 'dm-ckd']);
  assert.notEqual(sampleBundle(), sampleBundle());
});

test('4. the real package reader finds 10 ready sets and 3 pathways, no blockers', async () => {
  const r = await parsePackage(sampleBundle());
  assert.equal(r.proposals.filter((p) => p.blockers.length === 0).length, 10);
  assert.equal(r.pathways.length, 3);
  assert.equal(r.blockers.length, 0);
});

test('5. no URL, e-mail or id-like number in the data', () => {
  const t = bytes('shared', 'sample-package.json').toString('utf8');
  assert.doesNotMatch(t, /https?:\/\//i);
  assert.doesNotMatch(t, /@[a-z0-9-]+\.[a-z]{2,}/i);
  assert.doesNotMatch(t, /\b\d{9,}\b/);
});
