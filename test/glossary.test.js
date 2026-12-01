'use strict';
// Row U2.3c: the glossary in the EMR. Two byte copies from Studio, one generated page module, one lookup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');
const { build } = require('../scripts/sync-glossary');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const src = JSON.parse(rd('shared', 'GLOSSARY-SOURCE.json'));
const STUDIO = process.env.STUDIO_PATH;
const page = async () => {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; } });
  await new Promise((r) => setTimeout(r, 100));
  return dom.window;
};

test('1. the two copies match the hashes in shared/GLOSSARY-SOURCE.json', () => {
  assert.equal(src.form, 'glossary-source/1');
  assert.deepEqual(Object.keys(src.files).sort(), ['glossary.js', 'glossary.json']);
  for (const [name, info] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), info.sha256, `${name} was edited here or the source file is stale`);
});

test('2. with STUDIO_PATH set, the copies are byte-equal to the Studio files', { skip: !STUDIO && 'STUDIO_PATH not set' }, () => {
  for (const [name, info] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), sha(path.join(STUDIO, info.from)), name);
});

test('3. modules/93-glossary.js is exactly what the sync script builds (never hand-edited)', () => {
  assert.equal(rd('modules', '93-glossary.js'), build());
});

test('4. in the page, a term, an alias or a plain name is found; the glossary is frozen and adds one global', async () => {
  const w = await page();
  assert.equal(w.eval("EMR_GLOSSARY.status"), 'draft-unreviewed');
  assert.equal(w.eval('EMR_GLOSSARY.entries.length'), 17);
  assert.equal(w.eval("EMR_GLOSSARY.lookup('Context-Envelope').plain"), 'case snapshot');
  assert.equal(w.eval("EMR_GLOSSARY.lookup('problem to fix first').term"), 'blocker');
  assert.equal(w.eval("EMR_GLOSSARY.describe('pin').title"), 'locked version');
  assert.equal(w.eval("EMR_GLOSSARY.lookup('nothing at all')"), undefined);
  assert.equal(w.eval("EMR_GLOSSARY.lookup('__proto__')"), undefined);
  assert.equal(w.eval('Object.isFrozen(EMR_GLOSSARY) && Object.isFrozen(EMR_GLOSSARY.entries[0])'), true);
  for (const name of ['parseGlossary', 'cleanText', 'normalise', 'FORMAT', 'MAX_TEXT']) assert.equal(w.eval(`typeof ${name}`), 'undefined', `${name} leaked into the page scope`);
});

test('5. hostile glossary text stays text: the shipped entries hold no markup, and the module has no DOM, network or storage use', () => {
  const data = JSON.parse(rd('shared', 'glossary.json'));
  for (const e of data.entries) for (const t of [e.term, ...e.aliases, e.plain, e.meaning, e.example]) assert.doesNotMatch(t, /[<>&\u0000-\u001f]/, t);
  const mod = rd('modules', '93-glossary.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(mod, /innerHTML|outerHTML|insertAdjacentHTML|document\.|window\.|\bfetch\(|localStorage|sessionStorage|\beval\(|new Function/);
  assert.doesNotMatch(mod, /<\/script/i);
});

test('6. the generator refuses a file it cannot inline safely', () => {
  const p = path.join(root, 'shared', 'glossary.json');
  const orig = fs.readFileSync(p);
  try {
    const d = JSON.parse(orig); d.entries[0].example = 'x </script> y'; fs.writeFileSync(p, JSON.stringify(d));
    assert.throws(() => build(), /<\/script/);
    fs.writeFileSync(p, JSON.stringify({ format: 'other', entries: [] }));
    assert.throws(() => build(), /not the expected format/);
  } finally { fs.writeFileSync(p, orig); }
  assert.equal(sha(p), src.files['glossary.json'].sha256);
});
