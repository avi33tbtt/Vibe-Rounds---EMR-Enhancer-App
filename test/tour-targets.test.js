'use strict';
// Row U4.13c (EMR): for every step of every EMR tour, the target is on the clean page and the "next when" can be met, so a change to the page cannot silently break a tutorial.
// Prototype. Synthetic data only. Not for clinical use. The checker is test-side only (same rules as Studio's test/tour-targets.test.js); it does not touch the shared modules/95-tour.js. No database needed.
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
const read = (doc, selector) => { try { return { ok: true, node: doc.querySelector(selector) }; } catch { return { ok: false, node: null }; } };
const SIMPLE = /^([a-z][a-z0-9]*)?(#[A-Za-z][\w-]*)?((?:\.[A-Za-z][\w-]*)*)$/;
// Try to make an "exists" condition true the way the page could: add a node matching its last part under the part before it. Undoes itself.
function canMakeExist(doc, selector) {
  const parts = selector.trim().split(/\s*>\s*|\s+/);
  const m = SIMPLE.exec(parts[parts.length - 1]);
  if (!m || !(m[1] || m[2] || m[3])) return false;
  const parent = parts.length > 1 ? read(doc, parts.slice(0, -1).join(' ')).node : doc.body;
  if (!parent) return false;
  const n = doc.createElement(m[1] || 'span');
  if (m[2]) n.id = m[2].slice(1);
  for (const c of (m[3] || '').split('.').filter(Boolean)) n.classList.add(c);
  parent.append(n);
  const ok = doc.querySelector(selector) !== null;
  n.remove();
  return ok;
}
// The other way a page makes an "exists" condition true: an element that is already there gets a class (a tab button gets "on"). Strip the class names from the selector, find that element, add them, look again, undo.
function canMakeByClass(doc, selector) {
  const classes = [...selector.matchAll(/\.([A-Za-z][\w-]*)(?![^\[]*\])/g)].map((m) => m[1]);
  if (!classes.length) return false;
  const bare = selector.replace(/\.([A-Za-z][\w-]*)(?![^\[]*\])/g, '');
  const r = read(doc, bare);
  if (!r.ok || !r.node) return false;
  const added = classes.filter((c) => !r.node.classList.contains(c));
  added.forEach((c) => r.node.classList.add(c));
  const ok = doc.querySelector(selector) !== null;
  added.forEach((c) => r.node.classList.remove(c));
  return ok;
}
// All the problems of one tour on one document, as sentences that name the step. An empty list means every step can be shown and finished.
function tourProblems(T, tour, doc) {
  const c = T.checkTour(tour);
  if (!c.ok) return [c.sentence];
  const out = [];
  tour.steps.forEach((s, i) => {
    const at = `step ${i + 1} (${s.id})`;
    if (s.target !== null) {
      const r = read(doc, s.target);
      if (!r.ok) out.push(`${at}: the target cannot be read`); else if (!r.node) out.push(`${at}: the target is not on the page`);
    }
    const w = s.nextWhen;
    if (w.kind === 'manual') return;
    const r = read(doc, w.selector);
    if (!r.ok) return out.push(`${at}: the "next when" selector cannot be read`);
    if (T.nextWhenMet(doc, w)) return out.push(`${at}: the "next when" is already met on a clean page, so the step would move on by itself`);
    if (w.kind === 'exists' && !canMakeExist(doc, w.selector) && !canMakeByClass(doc, w.selector)) out.push(`${at}: nothing could make the "next when" true`);
    if (w.kind === 'text') {
      if (!r.node) return out.push(`${at}: the place where the text should appear is not on the page`);
      const old = r.node.textContent; r.node.textContent = w.text;
      const ok = T.nextWhenMet(doc, w); r.node.textContent = old;
      if (!ok) out.push(`${at}: the text could not make the "next when" true`);
    }
  });
  return out;
}

const KNOWN = ['clinician-case', 'reviewer-package']; // the EMR tours checked here
const OTHER_APP = ['demo', 'builder-pathway', 'read-result']; // tours the Start here cards may name that live in Studio and CCIS

test('1. the EMR tours are exactly the ones checked here, and every Start here card names one of them or an other-app tour', async () => {
  const w = await page();
  assert.deepEqual(Object.keys(w.eval('EMR_TOURS')).sort(), [...KNOWN].sort(), 'a tour was added to or removed from modules/96-tours.js: add it to KNOWN in this test');
  for (const c of w.eval('EMR_START_HERE').cards) assert.ok(KNOWN.includes(c.tour) || OTHER_APP.includes(c.tour), `card ${c.id} names an unknown tour ${c.tour}`);
});

test('2. every step of every EMR tour has its target on the clean page and a "next when" that can be met', async () => {
  const w = await page(), T = w.eval('EMR_TOUR'), tours = w.eval('EMR_TOURS');
  for (const id of KNOWN) assert.deepEqual(tourProblems(T, tours[id], w.document), [], id);
});

test('3. the checker catches a missing target, an unreadable selector, a step that moves on by itself, and a condition nothing can meet', async () => {
  const T = (await page()).eval('EMR_TOUR');
  const doc = new JSDOM('<body><div id="a"></div><div id="later"></div><p id="t">hello</p></body>').window.document;
  const tour = (nextWhen, target = '#a') => ({ id: 'x', title: 'X', steps: [{ id: 's', text: 'Step.', target, nextWhen }] });
  const has = (t, re) => assert.match(tourProblems(T, t, doc).join(' | '), re);
  assert.deepEqual(tourProblems(T, tour({ kind: 'manual' }), doc), []);
  has(tour({ kind: 'manual' }, '#gone'), /target is not on the page/);
  has(tour({ kind: 'manual' }, 'div:nope'), /target cannot be read/);
  has(tour({ kind: 'exists', selector: 'div:nope' }), /selector cannot be read/);
  has(tour({ kind: 'exists', selector: '#a' }), /already met/);
  assert.deepEqual(tourProblems(T, tour({ kind: 'exists', selector: '#later .chip' }), doc), []);
  has(tour({ kind: 'exists', selector: '#nowhere .chip' }), /nothing could make/);
  const tabs = new JSDOM('<body><nav><button data-t="x">X</button></nav></body>').window.document;
  assert.deepEqual(tourProblems(T, tour({ kind: 'exists', selector: 'nav button.on[data-t="x"]' }, 'nav'), tabs), []);
  assert.match(tourProblems(T, tour({ kind: 'exists', selector: 'nav button.on[data-t="y"]' }, 'nav'), tabs).join(' '), /nothing could make/);
  assert.equal(tabs.querySelector('button').className, '', 'the class is taken off again');
  assert.deepEqual(tourProblems(T, tour({ kind: 'text', selector: '#t', text: 'bye' }), doc), []);
  has(tour({ kind: 'text', selector: '#t', text: 'hello' }), /already met/);
  has(tour({ kind: 'text', selector: '#missing', text: 'x' }), /not on the page/);
  assert.deepEqual(tourProblems(T, tour({ kind: 'absent', selector: '#a' }), doc), []);
  has(tour({ kind: 'absent', selector: '#missing' }), /already met/);
  assert.equal(doc.getElementById('a') !== null && doc.getElementById('t').textContent === 'hello', true, 'the checker leaves the page as it found it');
});

test('4. breakage check: removing a target from the clean page makes test 2 fail, for each tour', async () => {
  for (const id of KNOWN) {
    const w = await page(), T = w.eval('EMR_TOUR'), t = w.eval('EMR_TOURS')[id];
    const i = t.steps.findIndex((s) => s.target !== null);
    w.document.querySelector(t.steps[i].target).remove();
    assert.match(tourProblems(T, t, w.document).join(' '), new RegExp(`step ${i + 1} .*target is not on the page`), id);
  }
});
