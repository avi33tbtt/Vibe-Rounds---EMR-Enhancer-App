'use strict';
// Row U4.3c: the guided-tour pieces in the EMR page. Three byte copies from Studio, one generated CSS block and module. Nothing starts a tour yet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { buildPage, buildModule, BEGIN, END } = require('../scripts/sync-tour');
const { pageHtml } = require('./html');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const src = JSON.parse(rd('shared', 'TOUR-SOURCE.json'));
const STUDIO = process.env.STUDIO_PATH;

test('1. the three copies match the hashes in shared/TOUR-SOURCE.json', () => {
  assert.equal(src.form, 'tour-source/1');
  assert.deepEqual(Object.keys(src.files), ['design-tour.css', 'tour-model.js', 'tour-panel.js']);
  for (const [name, f] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), f.sha256, `${name} was edited here or the source file is stale`);
});

test('2. against a Studio checkout (STUDIO_PATH) all three copies are byte for byte equal', { skip: !STUDIO || !fs.existsSync(path.join(STUDIO || '', 'src/tour-panel.js')) }, () => {
  for (const [name, f] of Object.entries(src.files)) assert.equal(sha(path.join(root, 'shared', name)), sha(path.join(STUDIO, f.from)), name);
});

test('3. the page block and the generated module are up to date, and a hand edit is caught', () => {
  const page = rd('emr-enhancer.html');
  assert.equal(buildPage(page), page);
  assert.equal(rd('modules', '95-tour.js'), buildModule());
  assert.notEqual(buildPage(page.replace(BEGIN, BEGIN + '\n.x{}')), page.replace(BEGIN, BEGIN + '\n.x{}'));
  assert.ok(page.indexOf(BEGIN) > page.indexOf('/* END shared page shell */') && page.indexOf(END) > page.indexOf(BEGIN));
});

test('4. the generated module adds one global, EMR_TOUR, with no import, storage or network', () => {
  const code = rd('modules', '95-tour.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.ok(code.trim().startsWith('const EMR_TOUR=(()=>{') && code.trim().endsWith('})();'), 'everything sits inside one function scope');
  assert.equal((code.match(/^const EMR_TOUR=/gm) || []).length, 1);
  assert.doesNotMatch(code, /^\s*(import|export)\s|innerHTML|localStorage|sessionStorage|\bfetch\(|\.style\b|eval\(/m);
});

test('5. on the page EMR_TOUR runs: start, Next, Escape, hostile text stays text', async () => {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', url: 'http://localhost/', beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; } });
  await new Promise((r) => setTimeout(r, 100));
  const { document } = dom.window;
  const T = dom.window.eval('EMR_TOUR');
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n; };
  const t = T.mountTour({ document, el, model: T, view: dom.window });
  const h = '<img src=x onerror=alert(1)>';
  assert.equal(t.start({ id: 'x', title: h, steps: [{ id: 's1', text: h, target: '#vrSteps', nextWhen: { kind: 'manual' } }, { id: 's2', text: 'Two.', target: null, nextWhen: { kind: 'manual' } }] }).ok, true);
  assert.equal(document.querySelector('.vr-tour-title').textContent, h);
  assert.equal(document.querySelector('.vr-tour img'), null);
  document.querySelectorAll('.vr-tour button')[1].click();
  assert.equal(document.querySelector('.vr-tour-step').textContent, 'Step 2 of 2');
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(t.isOpen(), false);
  assert.equal(t.start(null).ok, false);
});

test('6. the page loads the module before the wire script and keeps its banner', () => {
  const page = rd('emr-enhancer.html');
  assert.ok(page.indexOf('modules/95-tour.js') > page.indexOf('modules/95-shell-model.js') && page.indexOf('modules/95-tour.js') < page.indexOf('modules/90-wire.js'));
  assert.match(page, /Synthetic data, prototype\. Not for clinical use\./);
});
