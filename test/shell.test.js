'use strict';
// Row U3.2c: the shared page shell in the EMR page. Two byte copies from Studio, one generated CSS block and module, EMR settings and view.
// Checks the copies, the generated parts, the settings against the real page tabs, the view in jsdom (clicks, hostile config), and the banner.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { buildPage, buildModule, BEGIN, END } = require('../scripts/sync-shell');
const { pageHtml } = require('./html');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const src = JSON.parse(rd('shared', 'SHELL-SOURCE.json'));
const STUDIO = process.env.STUDIO_PATH;

async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}
const current = (d) => [...d.querySelectorAll('#vrSteps a[aria-current="step"]')].map((a) => a.getAttribute('href'));

test('1. both copies match the hashes in shared/SHELL-SOURCE.json', () => {
  assert.equal(src.form, 'shell-source/1');
  for (const [name, f] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), f.sha256, `${name} was edited here or the source file is stale`);
});

test('2. with STUDIO_PATH set, both copies are byte-equal to the Studio masters', { skip: !STUDIO && 'STUDIO_PATH not set' }, () => {
  for (const [name, f] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), sha(path.join(STUDIO, f.from)));
});

test('3. the CSS block in the page and modules/95-shell-model.js are exactly what the sync script builds (never hand-edited)', () => {
  const html = rd('emr-enhancer.html');
  assert.equal(html, buildPage(html));
  assert.equal(html.split(BEGIN).length, 2);
  assert.equal(html.split(END).length, 2);
  assert.equal(rd('modules', '95-shell-model.js'), buildModule());
});

test('4. the shell CSS is self-contained and the generated module has no import or export', () => {
  const html = rd('emr-enhancer.html');
  const block = html.slice(html.indexOf(BEGIN), html.indexOf(END));
  assert.doesNotMatch(block, /@import|url\(|https?:\/\//i);
  assert.match(block, /\.vr-shell\{/);
  const mod = rd('modules', '95-shell-model.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(mod, /^\s*(import|export)\s/m);
  assert.equal(rd('modules', '95-shell-model.js').match(/^const EMR_SHELL_MODEL=/m).length, 1);
});

test('5. every step of the EMR settings is a real tab of the page, in the page\'s order, and none is a hidden-until-allowed tab', async () => {
  const w = await page(), d = w.document;
  const tabs = [...d.querySelectorAll('nav button[data-t]')];
  const ids = tabs.map((b) => b.dataset.t);
  const steps = w.eval('EMR_SHELL').steps.map((s) => s.id);
  let at = -1;
  for (const id of steps) {
    const i = ids.indexOf(id);
    assert.ok(i > at, `step "${id}" is not a tab, or is out of order`);
    at = i;
    assert.notEqual(tabs[i].style.display, 'none', `step "${id}" points at a tab that starts hidden`);
  }
});

test('6. no second menu row and no Help block: nothing of the shell is drawn and no space is taken; the banner words are unchanged', async () => {
  const w = await page(), d = w.document;
  for (const id of ['vrSteps', 'vrShell', 'vrHelp']) assert.equal(d.getElementById(id), null, id);
  assert.equal(d.querySelectorAll('details.vr-help').length, 0, 'no Help button');
  assert.match(d.querySelector('.ban').textContent, /Synthetic data, prototype\. Not for clinical use\./);
  assert.equal(d.querySelector('.ban').nextElementSibling.tagName, 'HEADER', 'the header follows the banner directly');
  assert.equal(d.querySelector('header').nextElementSibling.id, 'pbanner', 'and the page content follows the header directly');
});

test('7. "Start here" is the first item of the top menu and opens its own pane with the cards', async () => {
  const w = await page(), d = w.document;
  const tabs = [...d.querySelectorAll('nav button[data-t]')];
  assert.equal(tabs[0].dataset.t, 'start');
  assert.equal(tabs[0].textContent, 'Start here');
  assert.ok(!d.getElementById('start').classList.contains('on'), 'the Case tab is still the one open at load');
  tabs[0].click();
  assert.ok(tabs[0].classList.contains('on') && d.getElementById('start').classList.contains('on'));
  assert.ok(d.querySelector('#start #vrStart details.start-here'), 'the cards are inside the Start here pane');
  assert.equal(d.querySelectorAll('#start [data-card]').length, 3);
  d.querySelector('nav button[data-t="lib"]').click();
  assert.ok(!d.getElementById('start').classList.contains('on'));
});

test('8. every existing tab id and data-t value is still there, and the Help text does not break the page', async () => {
  const w = await page(), d = w.document;
  const got = [...d.querySelectorAll('nav button[data-t]')].map((b) => b.dataset.t);
  for (const t of ['patients', 'summary', 'case', 'notes', 'problems', 'allergies', 'medications', 'orders', 'timeline', 'longitudinal', 'cases', 'bundles', 'create', 'lib', 'review', 'terms', 'codes']) assert.ok(got.includes(t), t);
  for (const id of ['navSummary', 'navProblems', 'navAllergies', 'navMedications', 'navOrders', 'navTimeline', 'navLongitudinal', 'navBundles', 'navReview', 'navTerms', 'who', 'pbanner']) assert.ok(d.getElementById(id), id);
});

test('9. a hostile config is shown as text only (no element, no handler); a bad config says so in one sentence', async () => {
  const w = await page(), d = w.document;
  const hostile = { appName: 'x', steps: [{ id: 'case', label: '<img src=x onerror=alert(1)>' }], help: { title: '<b>h</b>', lines: ['<script>alert(1)</script>'], target: null } };
  const sRoot = d.createElement('div'), hRoot = d.createElement('div');
  w.eval('mountShell').call(w, sRoot, hRoot, hostile);
  assert.equal(sRoot.querySelectorAll('img, script, b').length, 0);
  assert.match(sRoot.textContent, /<img src=x onerror=alert\(1\)>/);
  assert.equal(hRoot.querySelectorAll('script, b').length, 0);
  assert.match(hRoot.textContent, /<script>alert\(1\)<\/script>/);
  const bad = d.createElement('div');
  const r = w.eval('mountShell').call(w, bad, d.createElement('div'), { appName: '', steps: [], help: {} });
  assert.equal(r.ok, false);
  assert.match(bad.textContent, /needs an app name/);
});
