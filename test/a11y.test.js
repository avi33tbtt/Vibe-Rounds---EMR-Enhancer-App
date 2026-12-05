'use strict';
// Plan row U3.8c: automated accessibility checks on the EMR page (jsdom, signed out, no server; no axe-core until D-U5 is answered).
// Real focus order, 200% zoom, screen readers and screens that need a server are manual: Studio docs/A11Y-CHECKLIST.md. Synthetic data only.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function loaded() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 200));
  return dom.window.document;
}

const said = (el) => (el ? el.textContent.trim() : '');
function accessibleName(d, c) {
  const labelled = (c.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => said(d.getElementById(id))).join(' ').trim();
  if (labelled) return labelled;
  const aria = (c.getAttribute('aria-label') || '').trim();
  if (aria) return aria;
  const labels = [...(c.labels || [])].map(said).join(' ').trim();
  if (labels) return labels;
  return ['BUTTON', 'SUMMARY', 'A'].includes(c.tagName) ? said(c) : '';
}
const where = (c) => `${c.tagName.toLowerCase()}${c.type ? `[${c.type}]` : ''} in #${c.closest('[id]')?.id ?? '?'}`;



let doc;
const page = async () => (doc ??= await loaded());

test('1 language, title, zoom not blocked, synthetic-data banner', async () => {
  const d = await page();
  assert.ok(d.documentElement.lang);
  assert.ok(d.title.trim());
  assert.doesNotMatch(d.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '', /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/);
  assert.match(d.querySelector('.ban').textContent, /not for clinical use/i);
});

test('2 every input, select, textarea, button, link and summary has a name', async () => {
  const d = await page();
  const controls = [...d.querySelectorAll('input:not([type=hidden]),select,textarea,button,summary,a[href]')];
  assert.ok(controls.length > 20, `only ${controls.length} controls seen`);
  assert.deepEqual(controls.filter((c) => accessibleName(d, c) === '').map(where), []);
});

test('3 keyboard: no positive tabindex, no click-only box, no repeated id', async () => {
  const d = await page();
  assert.deepEqual([...d.querySelectorAll('[tabindex]')].filter((e) => Number(e.getAttribute('tabindex')) > 0).map(where), []);
  assert.equal(d.querySelectorAll('[onclick],div[role=button]:not([tabindex="0"]),span[role=button]:not([tabindex="0"]),a:not([href])').length, 0);
  const ids = [...d.querySelectorAll('[id]')].map((e) => e.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
});

test('4 one h1, no heading level skipped going down, focus ring never removed on screen', async () => {
  const d = await page();
  assert.equal(d.querySelectorAll('h1').length, 1);
  const skips = [];
  let last = 0;
  for (const h of d.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const n = Number(h.tagName[1]);
    if (n > last + 1) skips.push(`h${last} to h${n} in #${h.closest('[id]')?.id ?? '?'}`);
    last = n;
  }
  assert.deepEqual(skips, []);
  const css = d.querySelector('style').textContent;
  assert.match(css, /:focus-visible\{outline:3px solid var\(--vr-focus\)/);
  assert.doesNotMatch(css.replace(/@media print\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, ''), /outline\s*:\s*(none|0)\s*[;}!]/);
});

test('5 status badges carry words; tables have header cells', async () => {
  const d = await page();
  for (const t of d.querySelectorAll('table')) assert.ok(t.querySelector('th'), where(t));
  for (const b of d.querySelectorAll('.badge')) assert.match(b.textContent, /[A-Za-z]{2,}/);
});

test('6 messages that appear after an action are announced', async () => {
  const d = await page();
  for (const sel of ['#toast', '#caseMsg', '#narSt', '#pbAlerts']) {
    const e = d.querySelector(sel);
    assert.ok(e, sel);
    assert.ok(e.getAttribute('aria-live') || ['status', 'alert'].includes(e.getAttribute('role')), `${sel} is not announced`);
  }
});

test('7 everything that acts on a click can be reached with the keyboard', async () => {
  const d = await page();
  const bad = [...d.querySelectorAll('[data-act]')].filter((e) => (e.getAttribute('data-ev') ?? 'click') === 'click' && !['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY', 'A'].includes(e.tagName) && !e.hasAttribute('tabindex')).map(where);
  assert.deepEqual(bad, []);
});

test('8 Enter and Space on a clickable row act like a click; other keys do not', async () => {
  const d = await page(), w = d.defaultView;
  const row = d.querySelector('#elementList [data-act][tabindex="0"]');
  assert.ok(row);
  let clicks = 0;
  row.addEventListener('click', (e) => { clicks += 1; e.stopPropagation(); });
  for (const key of ['Enter', ' ', 'a']) row.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  assert.equal(clicks, 2);
});
