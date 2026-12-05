'use strict';
// Row U4.8c: the "?" popover in the EMR: byte copies, generated module, buttons on the headings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');
const sync = require('../scripts/sync-term-help.js');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}

test('1. the shared files match their recorded hashes and the generated parts are up to date', () => {
  const src = JSON.parse(rd('shared', 'TERM-HELP-SOURCE.json'));
  for (const [name, f] of Object.entries(src.files)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'shared', name))).digest('hex'), f.sha256, name);
  assert.equal(sync.buildModule(), rd('modules', '95-term-help.js'));
  assert.equal(sync.buildPage(rd('emr-enhancer.html')), rd('emr-enhancer.html'));
});

test('2. each static heading gets one button; every listed term is in the glossary', async () => {
  const w = await page(), d = w.document;
  for (const id of ['lib', 'create', 'bundles']) assert.equal(d.querySelectorAll('#' + id + ' > h3 + [data-term-help]').length, 1, id);
  for (const it of w.eval('EMR_GLOSSARY_HELP')) assert.ok(w.eval('EMR_GLOSSARY').describe(it.term), it.term);
});

test('3. the button opens the glossary meaning and Escape closes it', async () => {
  const w = await page(), d = w.document;
  const b = d.querySelector('#lib > h3 + [data-term-help]');
  b.click();
  assert.ok(d.querySelector('.vr-term-help').textContent.includes(w.eval('EMR_GLOSSARY').describe('element').meaning));
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(d.querySelector('.vr-term-help'), null);
});

test('4. a heading drawn later gets its button once; heading text from data stays text', async () => {
  const w = await page(), d = w.document;
  const h = d.createElement('h3');
  h.textContent = 'Clinical items <img src=x onerror=alert(1)>';
  d.querySelector('#packageBox').append(h);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(d.querySelectorAll('#packageBox [data-term-help]').length, 1);
  assert.equal(d.querySelector('#packageBox img'), null);
});
