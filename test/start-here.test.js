'use strict';
// Row U4.1c: "Start here" cards in the EMR page. One byte copy of the Studio card model, one generated module, EMR cards and view.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { buildModule } = require('../scripts/sync-start-here');
const { pageHtml } = require('./html');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const src = JSON.parse(rd('shared', 'START-HERE-SOURCE.json'));
const STUDIO = process.env.STUDIO_PATH;

async function page(mutate) {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  if (mutate) mutate(dom.window);
  return dom.window;
}

test('1. the copy matches the hash in shared/START-HERE-SOURCE.json', () => {
  assert.equal(src.form, 'start-here-source/1');
  assert.deepEqual(Object.keys(src.files), ['start-here-model.js']);
  assert.equal(sha(path.join(root, 'shared', 'start-here-model.js')), src.files['start-here-model.js'].sha256, 'edited here or the source file is stale');
});

test('2. with STUDIO_PATH set, the copy is byte-equal to the Studio master', { skip: !STUDIO && 'STUDIO_PATH not set' }, () => {
  assert.equal(sha(path.join(root, 'shared', 'start-here-model.js')), sha(path.join(STUDIO, src.files['start-here-model.js'].from)));
});

test('3. modules/95-start-here-model.js is exactly what the sync script builds, and has one global and no import', () => {
  const m = rd('modules', '95-start-here-model.js');
  assert.equal(m, buildModule());
  const code = m.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(code, /^\s*(import|export)\s|innerHTML|localStorage|sessionStorage|\bfetch\(|eval\(/m);
  assert.equal((m.match(/^const EMR_START_HERE_MODEL=/gm) || []).length, 1);
  fs.writeFileSync(path.join(require('node:os').tmpdir(), 'x.js'), m); // a hand edit of the copy would change the output
  assert.notEqual(buildModule(), m.replace('checkCards', 'checkCardz'));
});

test('4. the page draws three cards; the clinician and reviewer cards start a tour, the builder card says not ready; the banner is kept', async () => {
  const w = await page(), d = w.document;
  assert.equal(d.querySelector('#vrStart details.start-here > summary').textContent, 'Start here');
  const cards = [...d.querySelectorAll('#vrStart [data-card]')];
  assert.deepEqual(cards.map((c) => c.dataset.card), ['clinician', 'builder', 'reviewer']);
  assert.equal(cards[0].querySelectorAll('button').length, 1);
  assert.equal(cards[1].querySelectorAll('button').length, 0);
  assert.equal(cards[2].querySelectorAll('button').length, 1, 'the reviewer tour exists since U4.6');
  assert.match(cards[1].textContent, /The tour is not ready yet\./);
  assert.match(d.body.textContent, /Synthetic data, prototype\. Not for clinical use\./);
});

test('5. a card link presses the real tab; a tab that is not shown gets one plain sentence, and no tab moves', async () => {
  const w = await page(), d = w.document;
  const on = () => d.querySelector('nav button.on[data-t]').dataset.t;
  d.querySelector('[data-card=clinician] a').click();
  assert.equal(on(), 'patients');
  d.querySelector('[data-card=reviewer] a').click(); // the Review tab is hidden until a role may use it
  assert.equal(on(), 'patients');
  assert.match(d.querySelector('[data-card=reviewer]').textContent, /shown only to people with the right role/);
  d.querySelector('[data-card=builder] a').click();
  assert.equal(on(), 'lib');
});

test('6. the Start the tour button opens the tour panel with the first step and Escape closes it', async () => {
  const w = await page(), d = w.document;
  d.querySelector('[data-card=clinician] button').click();
  assert.match(d.querySelector('.vr-tour-title').textContent, /Record a case/);
  assert.equal(d.querySelector('.vr-tour-step').textContent, 'Step 1 of 9');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(d.querySelector('.vr-tour'), null);
});

test('7. hostile card data stays text, a script link is refused, and bad data draws one sentence', async () => {
  const w = await page(), d = w.document;
  const h = '<img src=x onerror=alert(1)>';
  const root = d.createElement('div'); d.body.append(root);
  const ok = w.eval('mountStartHere')(root, { cards: [{ id: 'a', title: h, summary: h, section: 'patients', tour: null }] }, [], null);
  assert.equal(ok.ok, true);
  assert.equal(root.querySelector('img'), null);
  assert.equal(root.querySelector('b').textContent, h);
  const bad = w.eval('mountStartHere')(root, { cards: [{ id: 'a', title: 't', summary: 's', section: 'javascript:alert(1)', tour: null }] }, [], null);
  assert.equal(bad.ok, false);
  assert.equal(root.querySelector('a'), null);
  assert.match(root.textContent, /link that is not allowed/);
});

test('8. the module draws with textContent only, stores nothing and keeps tab ids unchanged', () => {
  const code = rd('modules', '96-start-here.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML|localStorage|sessionStorage|\bfetch\(|eval\(|\.style\.[a-zA-Z]+\s*=[^=]/);
  assert.match(rd('emr-enhancer.html'), /<div id="vrStart" class="vr-start"><\/div>/);
});
