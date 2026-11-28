'use strict';
// Task D16b: lgConceptSeries (modules/79-longitudinal.js), the pure series-by-concept model. Loaded through the built page in jsdom; nothing is drawn.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

let w;
test.before(async () => {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', beforeParse(win) { win.fetch = async () => { throw new Error('offline'); }; } });
  await new Promise(r => setTimeout(r, 150)); w = dom.window;
});
const run = (events) => JSON.parse(w.eval(`JSON.stringify(lgConceptSeries(${JSON.stringify(events)}))`));
let id = 0;
const E = (o = {}) => { id++; return { key: 'observation:' + id, kind: 'observation', sourceId: id, at: `2026-01-${String(10 + id % 18).padStart(2, '0')}T08:00:00Z`, effectiveAt: `2026-01-${String(10 + id % 18).padStart(2, '0')}T08:00:00Z`,
  status: 'final', fieldKey: 'v', setSlug: 's1', value: id, unit: 'u', concept: null, ...o }; };
const pair = o => [E(o), E(o)];

test('1. two sets share a concept, same unit: one concept series with points from both and both fields listed', () => {
  const s = run([E({ concept: 'lab-a', setSlug: 's1', fieldKey: 'v' }), E({ concept: 'lab-a', setSlug: 's2', fieldKey: 'w' }), E({ concept: 'lab-a', setSlug: 's2', fieldKey: 'w' })]);
  assert.equal(s.length, 1); assert.equal(s[0].kind, 'concept'); assert.equal(s[0].concept, 'lab-a'); assert.equal(s[0].id, 'c:lab-a|u'); assert.equal(s[0].pts.length, 3); assert.equal(s[0].mixedUnits, false);
  assert.deepEqual(s[0].fields, [{ setSlug: 's1', fieldKey: 'v' }, { setSlug: 's2', fieldKey: 'w' }]);
});

test('2. same concept in two units: two series, both mixedUnits, no point in both', () => {
  const s = run([...pair({ concept: 'lab-b', unit: 'mmol/L' }), ...pair({ concept: 'lab-b', unit: 'mg/dL' })]);
  assert.equal(s.length, 2); assert.ok(s.every(x => x.mixedUnits === true)); assert.deepEqual(s.map(x => x.unit).sort(), ['mg/dL', 'mmol/L']);
  const keys = s.flatMap(x => x.pts.map(p => p.key)); assert.equal(new Set(keys).size, keys.length);
});

test('3. no concept: grouped by field and unit, with the same points lgSeries gives', () => {
  const ev = [...pair({ fieldKey: 'hba1c', unit: '%' }), ...pair({ fieldKey: 'hba1c', unit: 'mmol/mol' })];
  const s = run(ev); assert.deepEqual(s.map(x => [x.kind, x.id, x.mixedUnits]), [['field', 'f:hba1c|%', false], ['field', 'f:hba1c|mmol/mol', false]]);
  const old = JSON.parse(w.eval(`LG.events=${JSON.stringify(ev)}; JSON.stringify(lgSeries().map(g=>g.pts.map(p=>p.key)))`));
  assert.deepEqual(s.map(x => x.pts.map(p => p.key)).sort(), old.sort()); w.eval('LG.events=[]');
});

test('4. entered in error, text, empty and missing time are skipped and counted; nothing becomes 0', () => {
  const s = run([...pair({ concept: 'lab-d' }), E({ concept: 'lab-d', status: 'entered_in_error', value: 99 }), E({ concept: 'lab-d', value: 'unknown' }), E({ concept: 'lab-d', value: null }), E({ concept: 'lab-d', value: '' }), E({ concept: 'lab-d', at: null, effectiveAt: null })]);
  assert.equal(s.length, 1); assert.equal(s[0].pts.length, 2); assert.equal(s[0].skipped, 5); assert.ok(s[0].pts.every(p => p.v !== 0 && p.v !== 99));
});

test('5. a corrected original is not plotted and is counted as superseded; its correction is plotted', () => {
  const a = E({ concept: 'lab-e', value: 5 }), b = E({ concept: 'lab-e', value: 6 }), fix = E({ concept: 'lab-e', value: 7, status: 'amended', correctsId: a.sourceId });
  const s = run([a, b, fix]); assert.equal(s.length, 1); assert.equal(s[0].superseded, 1);
  assert.deepEqual(s[0].pts.map(p => p.v).sort(), [6, 7]);
});

test('6. fewer than two plottable points: no series', () => {
  assert.deepEqual(run([E({ concept: 'lab-f' })]), []); assert.deepEqual(run([E({ concept: 'lab-f' }), E({ concept: 'lab-f', value: 'x' })]), []); assert.deepEqual(run([]), []); assert.deepEqual(run(null), []);
});

test('7. inputs are not changed; order is stable; a hostile concept is no concept; hostile text is carried as data without error', () => {
  const ev = [...pair({ concept: '<img src=x onerror=alert(1)>', fieldKey: '<b>f</b>', setSlug: '"><script>' }), ...pair({ concept: 'lab-g' })], before = JSON.stringify(ev);
  const s = run(ev), again = run(ev.slice().reverse());
  assert.equal(JSON.stringify(ev), before); assert.deepEqual(s.map(x => x.id), again.map(x => x.id)); assert.deepEqual(s.map(x => x.id), ['c:lab-g|u', 'f:<b>f</b>|u']);
  assert.equal(s[1].kind, 'field'); assert.equal(s[1].concept, null); assert.equal(s[1].fields[0].setSlug, '"><script>');
  assert.equal(w.eval(`(()=>{const ev=${JSON.stringify(ev)};const b=JSON.stringify(ev);lgConceptSeries(ev);return b===JSON.stringify(ev)})()`), true);
});

test('8. names like __proto__ and constructor group correctly (as a concept only where it is a plain key)', () => {
  const s = run([...pair({ concept: 'constructor' }), ...pair({ concept: '__proto__' }), ...pair({ fieldKey: '__proto__', unit: 'z' }), ...pair({ fieldKey: 'constructor', unit: 'z' })]);
  // `__proto__` is not a plain key (it starts with an underscore), so that concept is ignored and the rows group by field and unit.
  assert.deepEqual(s.map(x => x.id).sort(), ['c:constructor|u', 'f:__proto__|z', 'f:constructor|z', 'f:v|u']); assert.ok(s.every(x => x.pts.length === 2));
  assert.equal(Object.getPrototypeOf(s[0]), Object.prototype);
});
