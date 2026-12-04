'use strict';
// Row U2.4d (Studio INTEGRATION_UX_PLAN): plain display names on the EMR page. No database. Prototype. Synthetic data only. Not for clinical use.
// Display only: ids, routes, data-act values, file names and formats keep their words (case 4).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// Appendix A words (display names are draft until U2.2). FHIR wording is left for U3.6 and listed in LEFT.
const OLD = /\belements?\b|\benvelopes?\b|\brun[- ]records?\b|\bmarket(?:place)?\b|\bconcepts?\b|\bartefacts?\b|\bworkspaces?\b|\bchecksums?\b|\bpinn?(?:ed|ing)?\b|\brule[- ]packs?\b|\bbundles?\b|\binformaticians?\b/i;
const LEFT = [/\bFHIR\b[^<]{0,40}\bBundle\b/i, /\bBundle\b[^<]{0,20}\bFHIR\b/i, /^Build bundle$/, /^informatician/i, /\bin the FHIR Bundle\b/];
const left = t => LEFT.some(r => r.test(t));

// Every piece of text a person could ever see in the markup: text nodes, button and option text, and the label-like attributes. Hidden parts included.
function pageTexts() {
  const dom = new JSDOM(read('emr-enhancer.html'), { runScripts: undefined });
  const d = dom.window.document, out = [];
  const walk = n => {
    if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t && !n.parentNode.closest('script,style')) out.push(t); return; }
    if (n.nodeType !== 1) return;
    for (const a of ['title', 'placeholder', 'aria-label', 'alt']) if (n.getAttribute(a)) out.push(n.getAttribute(a));
    n.childNodes.forEach(walk);
  };
  walk(d.body);
  return out;
}
// Quoted prose in the page script and in modules (a lead, not proof it is shown): strings with a space that are not code-like.
function codeStrings(src) {
  const out = [];
  for (const m of src.matchAll(/'([^'\n]{8,})'|"([^"\n]{8,})"|`([^`\n]{8,})`/g)) {
    const t = m[1] || m[2] || m[3];
    if (/ /.test(t) && !/^[\w./#:@-]+$/.test(t) && !/getElement|createElement|querySelector|data-|\/api\/|\.(?:concept|element)\b/.test(t)) out.push(t);
  }
  return out;
}

test('1. no old word in any text of the EMR page markup (FHIR wording is U3.6 and listed)', () => {
  const bad = pageTexts().filter(t => OLD.test(t) && !left(t));
  assert.deepEqual(bad, []);
});
test('2. no old word in the quoted sentences of the page script', () => {
  const html = read('emr-enhancer.html');
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  const bad = codeStrings(script).filter(t => OLD.test(t) && !left(t));
  assert.deepEqual(bad, []);
});
test('3. the plain names are on the page', () => {
  const all = pageTexts().join(' | ');
  for (const w of ['Add context / question set', 'Download case snapshot', 'Import analysis result', 'Question Set & Pathway Library', 'Import a shared library package', 'Generate question set', 'Create or generate a contextual question set'])
    assert.ok(all.includes(w), w);
});
test('4. display only: ids, actions, routes and the file name keep their words', () => {
  const html = read('emr-enhancer.html');
  for (const k of ['id="elementList"', 'id="ctx_dl"', 'data-act="ctxDownload"', 'data-act="ccisImportOpen"', 'id="ccis_file"', 'id="pkg_file"', 'data-act="generate"', 'data-act="saveElement"']) assert.ok(html.includes(k), k);
  assert.ok(/context-envelope/.test(html + read('modules/82-insights.js')), 'the downloaded file name is unchanged');
});
test('5. a hostile word list entry cannot hide: the checker flags old words in text and in attributes', () => {
  const dom = new JSDOM('<body><button title="Import run record">x</button><p>An element set</p></body>');
  const t = []; dom.window.document.querySelectorAll('*').forEach(n => { if (n.getAttribute('title')) t.push(n.getAttribute('title')); if (n.children.length === 0 && n.textContent) t.push(n.textContent); });
  assert.equal(t.filter(x => OLD.test(x)).length, 2);
});
test('6. U2.4d2: the package import screen (modules/91-packages.js) uses the plain names and no old word', () => {
  const src = read('modules/91-packages.js');
  assert.deepEqual(codeStrings(src).filter(t => OLD.test(t) && !left(t)), []);
  for (const w of ['Choose a shared library package file', '<h3>Clinical items</h3>', ' · defined by: ', 'A package file is a JSON object.']) assert.ok(src.includes(w), w);
  assert.ok(src.includes("data-act=\"pkgChoose\"") && /PKG\.list|concept_map/.test(src), 'actions and server field names unchanged');
});
test('7. U2.4d3: the library, trend, pin, insights and rule-prompt modules use the plain names and no old word', () => {
  for (const f of ['60-library', '79-longitudinal', '80-pins', '82-insights', '83-rule-prompts']) {
    const bad = codeStrings(read(`modules/${f}.js`)).filter(t => OLD.test(t) && !left(t) && !/\/api\/|\bkind==='concept'|e\.concept|x\.concept|\.fieldKey/.test(t));
    assert.deepEqual(bad, [], f);
  }
  const all = ['79-longitudinal', '80-pins', '82-insights', '83-rule-prompts'].map(f => read(`modules/${f}.js`)).join('\n');
  for (const w of ['This clinical item is recorded', 'The locked version and anything recorded', 'This analysis result was already imported.', ' · fingerprint ', 'set(s) of record checks']) assert.ok(all.includes(w), w);
});

test('8. U3.3c: the first-run card text (model and helper) uses the plain names and no old word', () => {
  for (const f of ['98-first-run', '50-cases']) {
    const bad = codeStrings(read(`modules/${f}.js`)).filter(t => OLD.test(t) && !left(t) && !/\/api\/|e\.concept|x\.concept|\.fieldKey/.test(t));
    assert.deepEqual(bad, [], f);
  }
  assert.ok(read('modules/98-first-run.js').includes('Register a patient to open the first case.'));
});
