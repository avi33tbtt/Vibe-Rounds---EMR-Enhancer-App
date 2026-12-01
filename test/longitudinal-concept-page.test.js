'use strict';
// Task D16: the trend selector shows concept series (modules/79-longitudinal.js lgTrend, lgTrendId, lgConceptNotes). Display only; jsdom, fake fetch.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function page(fetchImpl) {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = fetchImpl || (async () => { throw new Error('offline'); }); w.confirm = () => true; } });
  await new Promise(r => setTimeout(r, 150));
  return dom.window;
}
const res = (status, body) => ({ status, json: async () => body });
let n = 0;
const E = (o = {}) => { n++; const d = `2025-0${1 + (n % 9)}-1${n % 9}T08:00:00Z`; return { key: 'observation:' + n, kind: 'observation', kindLabel: 'Value', sourceId: n, caseId: 3, at: d, effectiveAt: d,
  recordedAt: d, status: 'final', by: 'doc', fieldKey: 'v', setSlug: 's1', value: n, unit: 'u', concept: null, contexts: [], scope: 'unmapped', scopeLabel: 'unmapped', ...o }; };
const body = events => ({ events, total: events.length, limit: 100, offset: 0, hiddenInError: 0, truncated: false });
async function load(events) {
  const w = await page(async () => res(200, body(events)));
  w.eval(`Srv.user = ${JSON.stringify({ username: 'u', role: 'x', perms: ['cases:read'] })}`); w.eval('CASE.patientId = 7');
  await w.eval('longitudinalLoad()'); return w;
}
const opts = w => [...w.document.querySelectorAll('#lg_trend option')].map(o => o.value);
const pick = async (w, v) => { const s = w.document.getElementById('lg_trend'); s.value = v; s.dispatchEvent(new w.Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 30)); };

test('1. two sets share a concept: one concept option, points from both sets, both fields listed under the chart', async () => {
  const w = await load([E({ concept: 'lab-a', setSlug: 's1', fieldKey: 'x' }), E({ concept: 'lab-a', setSlug: 's2', fieldKey: 'y' }), E({ concept: 'lab-a', setSlug: 's2', fieldKey: 'y' })]);
  assert.deepEqual(opts(w), ['', 'c:lab-a|u']);
  await pick(w, 'c:lab-a|u');
  assert.equal(w.document.querySelectorAll('#lg_chart circle').length, 3);
  const h = w.document.getElementById('lg_trend_box').textContent;
  assert.match(h, /From: s1\/x, s2\/y\./); assert.match(h, /lab-a \(u\) · clinical item/);
});

test('2. one concept in two units: two options with the mixed-units line; one chart never holds the other unit', async () => {
  const w = await load([E({ concept: 'g', unit: '%', value: 7 }), E({ concept: 'g', unit: '%', value: 8 }), E({ concept: 'g', unit: 'mmol/mol', value: 53 }), E({ concept: 'g', unit: 'mmol/mol', value: 64 })]);
  assert.deepEqual(opts(w), ['', 'c:g|%', 'c:g|mmol/mol']);
  await pick(w, 'c:g|%');
  const titles = [...w.document.querySelectorAll('#lg_chart circle title')].map(t => t.textContent);
  assert.equal(titles.length, 2); assert.ok(titles.every(t => / %$/.test(t))); assert.match(w.document.getElementById('lg_trend_box').textContent, /more than one unit; each unit is its own chart and nothing is converted/);
  assert.match(w.document.querySelector('#lg_trend option:nth-child(2)').textContent, /other units shown separately/);
});

test('3. concept-less events keep the old option value and the old wording', async () => {
  const w = await load([E({ fieldKey: 'hba1c', unit: '%' }), E({ fieldKey: 'hba1c', unit: '%' }), E({ fieldKey: 'hba1c', unit: '%', status: 'entered_in_error', inError: true })]);
  assert.deepEqual(opts(w), ['', 'hba1c|%']);
  await pick(w, 'hba1c|%');
  const h = w.document.getElementById('lg_trend_box').textContent;
  assert.match(h, /1 row\(s\) of this field and unit are not plotted/); assert.ok(!/From:/.test(h));
});

test('4. a field named c:lab (no concept) and a concept lab in the same unit are two distinct options', async () => {
  const w = await load([E({ fieldKey: 'c:lab' }), E({ fieldKey: 'c:lab' }), E({ concept: 'lab', fieldKey: 'z' }), E({ concept: 'lab', fieldKey: 'z' })]);
  const o = opts(w).filter(Boolean); assert.equal(new Set(o).size, 2); assert.ok(o.includes('c:lab|u') && o.includes('f:c:lab|u'));
  await pick(w, 'f:c:lab|u'); assert.match(w.document.getElementById('lg_chart').getAttribute('aria-label'), /Trend of c:lab/);
});

test('5. error, text and empty rows are not plotted or zero; the replaced original is absent and the superseded line shows', async () => {
  const w = await load([E({ concept: 'k', value: 5 }), E({ concept: 'k', value: 6 }), E({ concept: 'k', value: 999, status: 'entered_in_error', inError: true }),
    E({ concept: 'k', value: null }), E({ concept: 'k', value: 'Unknown' }), E({ key: 'observation:900', sourceId: 900, concept: 'k', value: 111 }),
    E({ key: 'observation:901', sourceId: 901, concept: 'k', value: 7, correctsId: 900 })]);
  await pick(w, 'c:k|u');
  const svg = w.document.getElementById('lg_chart').outerHTML; const t = w.document.getElementById('lg_trend_box').textContent;
  assert.equal(w.document.querySelectorAll('#lg_chart circle').length, 3, '5, 6, 7');
  assert.ok(!/999|111|>0</.test(svg)); assert.match(t, /3 row\(s\) of this clinical item and unit are not plotted/); assert.match(t, /1 value\(s\) replaced by a later correction are not plotted/);
});

test('6. hostile concept, field and set names are escaped; no element is created', async () => {
  const bad = '<img src=x onerror=alert(1)>';
  const w = await load([E({ fieldKey: bad, setSlug: bad }), E({ fieldKey: bad, setSlug: bad }), E({ concept: 'ok', fieldKey: bad, setSlug: bad }), E({ concept: 'ok', fieldKey: bad, setSlug: bad })]);
  await pick(w, 'c:ok|u');
  assert.equal(w.document.querySelector('#longitudinalBox img'), null);
  assert.match(w.document.getElementById('lg_trend_box').textContent, /From: <img src=x onerror=alert\(1\)>\/<img/);
});

test('7. choosing a concept option through the real change handler draws the chart; a point opens the drawer', async () => {
  const w = await load([E({ concept: 'c1', key: 'observation:71', sourceId: 71 }), E({ concept: 'c1', key: 'observation:72', sourceId: 72 })]);
  assert.ok(!w.document.getElementById('lg_chart')); await pick(w, 'c:c1|u'); assert.ok(w.document.getElementById('lg_chart'));
  w.document.querySelector('#lg_chart circle').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await new Promise(r => setTimeout(r, 30));
  assert.ok(w.document.getElementById('lg_drawer')); assert.match(w.eval('LG.sel'), /^observation:7[12]$/);
});

test('8. a stale LG.trend after a reload (series gone) gives no chart and no error', async () => {
  const w = await load([E({ concept: 'c2' }), E({ concept: 'c2' })]); await pick(w, 'c:c2|u'); assert.ok(w.document.getElementById('lg_chart'));
  w.eval('LG.trend = "c:gone|u"'); w.eval('renderLongitudinal()');
  assert.ok(!w.document.getElementById('lg_chart')); assert.ok(w.document.getElementById('lg_trend_box'));
});
