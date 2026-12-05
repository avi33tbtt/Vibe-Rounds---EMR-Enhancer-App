'use strict';
// Rows U4.4a and U4.4b: the clinician tour "Record a case and read the result" is valid data, every target is on the page, and it runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

const rd = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}

test('1. the tour is valid and has nine steps: four for recording, five for reading the result', async () => {
  const w = await page();
  const t = w.eval('EMR_TOURS')['clinician-case'];
  assert.equal(w.eval('EMR_TOUR').checkTour(t).ok, true);
  assert.deepEqual([...t.steps.map((s) => s.id)], ['patients', 'case', 'pathway', 'values', 'snapshot', 'before', 'statuses', 'import', 'acknowledge']);
});

test('2. every step points at an element that is on the clean page, and every "next when" can be read', async () => {
  const w = await page(), d = w.document;
  const T = w.eval('EMR_TOUR'), t = w.eval('EMR_TOURS')['clinician-case'];
  for (const s of t.steps) {
    assert.ok(d.querySelector(s.target), 'no target on the page for step ' + s.id + ': ' + s.target);
    if (s.nextWhen.kind !== 'manual') assert.doesNotThrow(() => T.nextWhenMet(d, s.nextWhen));
  }
});

test('3. the two status sentences come from the shared status words, and the text has no old jargon or advice words', async () => {
  const w = await page();
  const t = w.eval('EMR_TOURS')['clinician-case'], words = w.eval('CCIS_STATUS');
  const text = t.steps.find((s) => s.id === 'statuses').text;
  for (const id of ['needs-data', 'indeterminate']) { const s = words.find((x) => x.id === id); assert.ok(text.includes(s.label + ': ' + s.meaning)); }
  const all = t.steps.map((s) => s.text).join(' ');
  assert.doesNotMatch(all, /\b(market|marketplace|concept|element|envelope|artefact|checksum|run record|workspace|blocker|informatician)\b/i);
  assert.doesNotMatch(all, /\d|\b(dose|mg|should treat|recommend|diagnos)/i);
  assert.ok(t.steps.every((s) => s.text.length <= 300));
});

test('4. the tour runs from the card through all nine steps; Next on the last step is Done; the page keeps its record', async () => {
  const w = await page(), d = w.document;
  const before = d.querySelector('#forms').innerHTML;
  d.querySelector('[data-card=clinician] button').click();
  const next = () => d.querySelectorAll('.vr-tour button')[1];
  for (let i = 1; i <= 9; i++) {
    assert.equal(d.querySelector('.vr-tour-step').textContent, `Step ${i} of 9`);
    if (i < 9) next().click();
  }
  assert.equal(next().textContent, 'Done');
  next().click();
  assert.equal(d.querySelector('.vr-tour'), null);
  assert.equal(d.querySelector('#forms').innerHTML, before, 'the tour changed nothing in the case');
  assert.equal(d.querySelector('.vr-tour-target'), null);
});

test('5. step 3 notices when a pathway has been applied (the "next when" is met) but never moves on by itself', async () => {
  const w = await page(), d = w.document;
  d.querySelector('[data-card=clinician] button').click();
  const next = () => d.querySelectorAll('.vr-tour button')[1];
  next().click(); next().click();
  assert.equal(d.querySelector('.vr-tour-step').textContent, 'Step 3 of 9');
  const chip = d.createElement('span'); chip.className = 'chip'; d.getElementById('appliedChips').append(chip);
  await new Promise((r) => setTimeout(r, 30));
  assert.match(d.querySelector('.vr-tour').textContent, /This step is done\. Press Next to go on\./);
  assert.equal(d.querySelector('.vr-tour-step').textContent, 'Step 3 of 9');
});

test('6. the module stores nothing and makes no request', () => {
  const code = rd('modules', '96-tours.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(code, /localStorage|sessionStorage|\bfetch\(|innerHTML|eval\(/);
});
