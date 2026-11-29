'use strict';
// Row G3a (Studio tracker): a Studio-built dm-ckd package bundle, kept as a fixture and read by the real parser. Pure: no database, no server.
// Prototype. Synthetic data only. Not for clinical use. Native path only: no FHIR (ED-20).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { parsePackage } = require('../package-import');

const dir = path.join(__dirname, 'fixtures', 'studio');
const bytes = fs.readFileSync(path.join(dir, 'dm-ckd-package-bundle.json'));
const man = JSON.parse(fs.readFileSync(path.join(dir, 'MANIFEST.json'), 'utf8'));
const bundle = () => JSON.parse(bytes.toString('utf8'));
const types = b => b.artefacts.map(a => a.document.manifest.type);
let C;
test.before(async () => { C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); });

test('1. the file bytes match the MANIFEST SHA-256 (no hand edit)', () => {
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), man.sha256);
});

test('2. the folder holds exactly the one file, and the MANIFEST has the banner and both commits', () => {
  assert.deepEqual(fs.readdirSync(dir).sort(), ['MANIFEST.json', man.file].sort());
  assert.match(man.note, /Synthetic data only\. Not for clinical use\./);
  assert.match(man.studioCommit, /^[0-9a-f]{40}$/);
  assert.match(man.ccisCommit, /^[0-9a-f]{40}$/);
});

test('3. parsePackage: ok, 0 blockers, 10 elements all ready, 3 pathways, counts equal the MANIFEST', async () => {
  const r = await parsePackage(bundle());
  assert.equal(r.ok, true);
  assert.deepEqual(r.blockers, []);
  assert.deepEqual(r.counts, man.counts);
  assert.deepEqual(r.pathways.map(p => p.slug).sort(), man.pathways);
});

test('4. every pathway is free of blockers and the concept map is clean', async () => {
  const r = await parsePackage(bundle());
  for (const p of r.pathways) assert.deepEqual(p.blockers, [], p.slug);
  assert.equal(r.blockers.filter(b => b.artefact === '').length, 0);
});

test('5. a changed artefact with the old checksum is a checksum blocker', async () => {
  const b = bundle();
  b.artefacts.find(a => a.document.manifest.type === 'contextual-element').document.intent.purpose += 'x';
  const r = await parsePackage(b);
  assert.equal(r.ok, false);
  assert.ok(r.blockers.some(x => x.code === 'checksum'));
});

test('6. the file holds one terminology package, one group, 3 pathways and 10 elements, nothing else', () => {
  const t = types(bundle()), n = x => t.filter(y => y === x).length;
  assert.deepEqual([n('terminology-package'), n('element-group'), n('pathway'), n('contextual-element')], [1, 1, 3, 10]);
  assert.equal(t.length, 15);
});

test('7. no FHIR resource anywhere in the file (ED-20)', () => {
  assert.ok(!/"resourceType"/.test(bytes.toString('utf8')));
  assert.equal(bundle().format, 'ccis-package-bundle/1');
});

test('8. a hostile label with a valid checksum is a blocker and its text is never echoed', async () => {
  const b = bundle(), e = b.artefacts.find(a => a.document.manifest.type === 'contextual-element');
  e.document.fields[0].label = '<img onerror=HOSTILE>';
  e.checksum = C.checksumOf(C.canonicalize(e.document).text);
  const r = await parsePackage(b);
  assert.equal(r.ok, false);
  assert.ok(r.blockers.some(x => x.code === 'text-not-plain'));
  assert.ok(!JSON.stringify(r).includes('HOSTILE'));
});
