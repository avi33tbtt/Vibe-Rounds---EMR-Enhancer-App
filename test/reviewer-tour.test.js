'use strict';
// Rows U4.6a and U4.6b: the reviewer tour "Review a package" is valid data, every target is on the clean page, and it runs from the reviewer card.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}

test('1. the tour is valid with seven steps (three to import and read, four to accept, review, two reviewers, publish)', async () => {
  const w = await page(), t = w.eval('EMR_TOURS')['reviewer-package'];
  assert.equal(w.eval('EMR_TOUR').checkTour(t).ok, true);
  assert.deepEqual([...t.steps.map((s) => s.id)], ['import', 'problems', 'items', 'accept', 'review', 'two-reviewers', 'publish']);
  assert.equal(t.id, w.eval('EMR_START_HERE').cards.find((c) => c.id === 'reviewer').tour);
});

test('2. every target is on the clean page; the text has no old jargon, figures or advice', async () => {
  const w = await page(), d = w.document, t = w.eval('EMR_TOURS')['reviewer-package'];
  for (const s of t.steps) assert.ok(d.querySelector(s.target), s.id + ': ' + s.target);
  const all = t.steps.map((s) => s.text).join(' ');
  assert.doesNotMatch(all, /\b(market|marketplace|concept|element|envelope|artefact|checksum|workspace|blocker|informatician)\b/i);
  assert.doesNotMatch(all, /\d|\b(dose|mg|recommend|diagnos)/i);
  assert.ok(t.steps.every((s) => s.text.length <= 300));
});

test('3. the reviewer card starts it, it walks seven steps, Done closes it, and the page is unchanged', async () => {
  const w = await page(), d = w.document;
  const before = d.getElementById('packageBox').innerHTML + d.getElementById('reviewBox').innerHTML;
  d.querySelector('[data-card=reviewer] button').click();
  const next = () => d.querySelectorAll('.vr-tour button')[1];
  for (let i = 1; i <= 7; i++) { assert.equal(d.querySelector('.vr-tour-step').textContent, `Step ${i} of 7`); if (i < 7) next().click(); }
  assert.equal(next().textContent, 'Done');
  next().click();
  assert.equal(d.querySelector('.vr-tour'), null);
  assert.equal(d.getElementById('packageBox').innerHTML + d.getElementById('reviewBox').innerHTML, before);
});
