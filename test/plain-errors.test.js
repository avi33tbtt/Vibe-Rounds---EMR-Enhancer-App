'use strict';
// Row U2.5e: plain-language error text in the EMR. Two byte copies from Studio, one EMR-owned blocker file, one generated page module.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');
const { build } = require('../scripts/sync-plain-errors');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const src = JSON.parse(rd('shared', 'PLAIN-ERRORS-SOURCE.json'));
const own = JSON.parse(rd('shared', 'emr-blockers.json'));
const STUDIO = process.env.STUDIO_PATH;
const page = async () => {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; } });
  await new Promise((r) => setTimeout(r, 100));
  return dom.window;
};
const HOSTILE = ['<img src=x onerror=1>', '</p><script>alert(1)</script>', '"><svg onload=1>', 'javascript:alert(1)', '<'.repeat(3000)];

// Every code the server can send as a blocker, read from the source files so a new code without text fails here.
const serverCodes = () => {
  const codes = new Set();
  for (const f of ['package-import.js', 'package-pathway.js', 'rule-pack-import.js']) {
    const t = rd(f);
    for (const m of t.matchAll(/push\(\{[^}]*?code: '([a-z0-9-]+)'/g)) codes.add(m[1]);
    for (const m of t.matchAll(/add\('([a-z0-9-]+)'/g)) codes.add(m[1]);
  }
  for (const l of ['syntax', 'structural', 'reference-integrity', 'semantic', 'graph-and-compatibility', 'executable-safety', 'test-verification', 'governance']) codes.add(`validator-${l}`);
  return [...codes];
};

test('1. the two Studio copies match the hashes in shared/PLAIN-ERRORS-SOURCE.json', () => {
  assert.equal(src.form, 'plain-errors-source/1');
  assert.deepEqual(Object.keys(src.files).sort(), ['plain-errors.js', 'plain-errors.json']);
  for (const [name, info] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), info.sha256, `${name} was edited here or the source file is stale`);
});

test('2. with STUDIO_PATH set, the copies are byte-equal to the Studio files', { skip: !STUDIO && 'STUDIO_PATH not set' }, () => {
  for (const [name, info] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), sha(path.join(STUDIO, info.from)), name);
});

test('3. modules/94-plain-errors.js is exactly what the sync script builds (never hand-edited)', () => {
  assert.equal(rd('modules', '94-plain-errors.js'), build());
});

test('4. every blocker code the server can send has an EMR entry, and no EMR entry is left over (plus parameter-not-enabled)', () => {
  const codes = serverCodes();
  assert.ok(codes.length >= 20, `only ${codes.length} codes were read`);
  const have = new Set(own.entries.map((e) => e.code));
  assert.deepEqual(codes.filter((c) => !have.has(c)), []);
  assert.deepEqual([...have].filter((c) => !codes.includes(c) && c !== 'parameter-not-enabled'), []);
});

test('5. the text: three short sentences each, no markup, no figures, no treatment words; EMR codes do not shadow the Studio families', () => {
  for (const e of own.entries) {
    for (const k of ['what', 'why', 'next']) { assert.match(e[k], /[.]$/, `${e.code}.${k}`); assert.ok(e[k].length <= 240, `${e.code}.${k}`); }
    const all = `${e.what} ${e.why} ${e.next}`;
    assert.doesNotMatch(all, /[<>&]|\d/, e.code);
    assert.doesNotMatch(all, /\b(dose|dosage|prescribe|treat(ment)?|diagnos\w*|recommend\w*|mg|mmol|artefact|checksum|envelope|concept|element|marketplace)\b/i, e.code);
    assert.doesNotMatch(e.code, /^(M|S|R|E|P|C|W)-\d|^CCIS-/, `${e.code} would clash with a Studio code`);
  }
  assert.equal(own.status, 'draft-unreviewed');
});

test('6. in the page: an EMR code, a Studio family code and a status are found; R- codes and unknown codes get the general sentence', async () => {
  const w = await page();
  assert.equal(w.eval("EMR_PLAIN.status"), 'draft-unreviewed');
  assert.match(w.eval("EMR_PLAIN.describe('no-fields').what"), /no questions/);
  assert.equal(w.eval("EMR_PLAIN.describe('no-fields').details"), 'Code: no-fields');
  assert.equal(w.eval("EMR_PLAIN.describe('M-001').known"), true);
  assert.equal(w.eval("EMR_PLAIN.describe('CCIS-V3-001').known"), true);
  assert.equal(w.eval("EMR_PLAIN.describe('parameter-not-enabled').known"), true);
  for (const c of ['R-001', 'R-013', 'E-001', '__proto__', 'constructor', 'toString', '', null, 5]) {
    const d = w.eval(`EMR_PLAIN.describe(${JSON.stringify(c)})`);
    assert.equal(d.known, false, String(c));
  }
  assert.equal(w.eval("EMR_PLAIN.describe(undefined).details"), 'No code was given.');
  assert.equal(w.eval('Object.isFrozen(EMR_PLAIN)'), true);
  for (const name of ['parsePlainErrors', 'cleanText', 'UNKNOWN', 'SHARED', 'FORMAT', 'MAX_TEXT']) assert.equal(w.eval(`typeof ${name}`), 'undefined', `${name} leaked into the page scope`);
});

test('7. the package screen: a blocker shows three plain sentences and the code, message and place only inside a closed Details; hostile text stays text', async () => {
  const w = await page();
  const html = w.eval(`pkgBlocker(${JSON.stringify({ code: 'no-fields', message: 'The element has no fields.', path: '/fields' })})`);
  const box = new JSDOM(`<div id="r">${html}</div>`).window.document.getElementById('r');
  const d = box.querySelector('details');
  assert.ok(d && !d.hasAttribute('open'));
  assert.match(d.textContent, /Code: no-fields/);
  assert.match(d.textContent, /The element has no fields\./);
  assert.match(d.textContent, /\/fields/);
  const outside = box.textContent.replace(d.textContent, '');
  assert.doesNotMatch(outside, /no-fields/);
  assert.match(outside, /Problem to fix first/);
  for (const h of HOSTILE) {
    const hostile = w.eval(`pkgBlocker(${JSON.stringify({ code: h, message: h, path: h })})`);
    const r = new JSDOM(`<div id="r">${hostile}</div>`).window.document.getElementById('r');
    assert.equal(r.querySelectorAll('script,img,svg,a,iframe').length, 0, h.slice(0, 20));
    assert.equal([...r.querySelectorAll('*')].some((e) => [...e.attributes].some((a) => /^on/i.test(a.name))), false);
    assert.match(r.textContent, /Something stopped this step\./);
  }
  assert.match(w.eval('pkgBlocker(null)'), /Something stopped this step\./);
});

test('8. the CCIS insights panel: a result waiting on a local setting gets one plain sentence; other results get none; the record is not changed', async () => {
  const w = await page();
  const on = w.eval(`ccisResult({ outputId: 'o1', kind: 'value', state: 'parameter-not-enabled', dependsOnParameters: ['p1'] })`);
  assert.match(on, /Setting off \(needs a local setting: p1\)/);
  assert.match(on, /switched off/);
  const off = w.eval(`ccisResult({ outputId: 'o2', kind: 'value', state: 'documented', value: { amount: 1, unit: 'u' } })`);
  assert.doesNotMatch(off, /switched off/);
  assert.equal(w.eval(`ccisWhySetting({ state: '<img src=x>' })`), '');
});

test('9. the new module and the page code use no HTML-writing, network or storage in the module itself', () => {
  const mod = rd('modules', '94-plain-errors.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(mod, /innerHTML|outerHTML|insertAdjacentHTML|document\.|window\.|\bfetch\(|localStorage|sessionStorage|\beval\(|new Function/);
  assert.doesNotMatch(mod, /<\/script/i);
});
