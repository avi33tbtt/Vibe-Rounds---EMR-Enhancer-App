'use strict';
// Row U1.7c (Studio INTEGRATION_UX_PLAN): concept keys are shown label first, key second, where the package carries a label.
// Server part (package-pathway.js conceptMap, through parsePackage): pure. Page part (modules/10-escape.js labelFirst, modules/91-packages.js pkgMap,
// modules/79-longitudinal.js trend picker): jsdom, fake fetch. The label is DISPLAY ONLY: keys, owners, users and statuses are not changed.
// The page helper and CCIS `ccis-concept-labels.js` must agree: that test needs CCIS_PATH (a CCIS checkout) and is skipped without it.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');
const { parsePackage } = require('../package-import');
const { MAX_LABEL } = require('../package-pathway');
const { pageHtml } = require('./html');

let C;
test.before(async () => { C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); });
const sum = doc => C.checksumOf(C.canonicalize(doc).text);
const art = doc => ({ checksum: sum(doc), document: doc });
const clone = x => JSON.parse(JSON.stringify(x));
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const bundle = (...docs) => ({ format: 'ccis-package-bundle/1', artefacts: docs.map(art) });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }], valueSets: [] };
const VITALS = { manifest: man('core.vitals', 'contextual-element', 'Vitals'), intent: { purpose: 'Record vital signs.' },
  fields: [{ key: 'hr', label: 'Heart rate', type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 'unbounded' }, concept: loc('pulse-rate'), 'x-emrFieldId': 'hr_bpm' }] };
const USER = { manifest: man('x.user', 'contextual-element', 'User'), fields: [{ key: 'pulse', label: 'Pulse', type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc('pulse-rate'), ownedBy: { element: 'core.vitals', key: 'hr' } }] };
const entry = async (...docs) => { const r = await parsePackage(bundle(...docs)); assert.equal(r.conceptMap.length, 1); return r.conceptMap[0]; };
const withTerms = display => ({ ...TERMS, concepts: [{ key: 'pulse-rate', display }] });

// ---------- server: where the label comes from ----------
test('1. label order: the bundle\'s concept display, then the owner field label, then a user field label', async () => {
  assert.equal((await entry(TERMS, VITALS, USER)).label, 'Pulse rate');
  const noTerms = { ...TERMS, concepts: [] };
  assert.equal((await entry(noTerms, VITALS, USER)).label, 'Heart rate');
  const v = clone(VITALS); v.fields[0].label = '<b>x</b>';   // owner label is not plain text: that field has no label here, a blocker is raised elsewhere
  assert.equal((await entry(noTerms, v, USER)).label, 'Pulse');
});
test('2. no usable label: the entry has no label property at all (the page shows the key alone)', async () => {
  const same = clone(VITALS); same.fields[0].label = 'pulse-rate';   // equal to the key: nothing to add
  const e = await entry({ ...TERMS, concepts: [] }, same);
  assert.equal(Object.prototype.hasOwnProperty.call(e, 'label'), false);
  assert.deepEqual(Object.keys(e).sort(), ['concept', 'owner', 'status', 'users']);
});
test('3. a label that is not plain or is longer than the limit is left out, never cut', async () => {
  assert.equal((await entry(withTerms('<img src=x onerror=alert(1)>'), VITALS, USER)).label, 'Heart rate', 'markup display falls to the field label');
  assert.equal((await entry(withTerms('javascript:alert(1)'), VITALS, USER)).label, 'Heart rate');
  const long = 'x'.repeat(MAX_LABEL + 1);
  assert.equal((await entry(withTerms(long), VITALS, USER)).label, 'Heart rate');
  assert.equal((await entry(withTerms('y'.repeat(MAX_LABEL)), VITALS, USER)).label, 'y'.repeat(MAX_LABEL), 'exactly the limit is kept whole');
});
test('4. the label changes nothing else in the entry, and the same input gives the same output', async () => {
  const a = (await entry(TERMS, VITALS, USER)), b = (await entry({ ...TERMS, concepts: [] }, VITALS, USER));
  const strip = ({ label, ...rest }) => rest;
  assert.deepEqual(strip(a), strip(b));
  assert.deepEqual(strip(a), { concept: 'pulse-rate', owner: { set: 'core-vitals', field: 'hr_bpm' }, users: [{ set: 'x-user', field: 'pulse' }], status: 'ok' });
  assert.equal(JSON.stringify(await entry(TERMS, VITALS, USER)), JSON.stringify(await entry(TERMS, VITALS, USER)));
});

// ---------- page ----------
async function page(fetchImpl) {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = fetchImpl || (async () => { throw new Error('offline'); }); w.confirm = () => true; } });
  await new Promise(r => setTimeout(r, 150));
  return dom.window;
}
const res = (status, body) => ({ status, json: async () => body });
const HOSTILE = '<img src=x onerror=alert(1)>';
const LONG = 'L'.repeat(100);
const CASES = [['Pulse rate', 'pulse-rate'], [undefined, 'pulse-rate'], ['', 'k'], ['k', 'k'], ['Label', ''], ['Label', undefined], [5, 'k'], ['a\u0000b\u001fc\u007fd', 'k'],
  ['  spaced   out  ', 'k'], [LONG, 'k'], [HOSTILE, 'k'], [null, null]];

test('5. the page helper: label first, key second; no label or a label equal to the key gives the key alone; control characters and long text are cleaned', async () => {
  const w = await page();
  const f = (l, k) => w.labelFirst(l, k);
  assert.equal(f('Pulse rate', 'pulse-rate'), 'Pulse rate (pulse-rate)');
  assert.equal(f(undefined, 'pulse-rate'), 'pulse-rate'); assert.equal(f('', 'k'), 'k'); assert.equal(f('k', 'k'), 'k');
  assert.equal(f('Label', ''), 'Label'); assert.equal(f(null, null), ''); assert.equal(f(5, 'k'), 'k');
  assert.equal(f('a\u0000b\u001fc\u007fd', 'k'), 'a b c d (k)');
  assert.equal(f('  spaced   out  ', 'k'), 'spaced out (k)');
  assert.equal(f(LONG, 'k'), 'L'.repeat(80) + '... (k)');
});
test('6. the page helper gives the same text as CCIS ccis-concept-labels.js (needs CCIS_PATH)', { skip: !process.env.CCIS_PATH && 'set CCIS_PATH to a CCIS checkout' }, async () => {
  const ccis = await import(pathToFileURL(path.join(process.env.CCIS_PATH, 'ccis-concept-labels.js')).href);
  const w = await page();
  for (const [l, k] of CASES) assert.equal(w.labelFirst(l, k), ccis.labelFirst(l, k), JSON.stringify([l, k]));
});

const IMP = cm => ({ id: 1, bundle_hash: 'abcdef0123456789', summary: {}, blockers: [], concept_map: cm, proposals: [] });
function server(imp) {
  return async u => {
    if (u === '/api/me') return res(401, {});
    if (u === '/api/import/packages') return res(200, { imports: [{ id: 1, bundle_hash: 'abcdef0123456789', staged_by: 'doc', staged_at: '2026-11-28T09:00:00Z', staged_count: 0, accepted_count: 0, rejected_count: 0 }] });
    if (/^\/api\/import\/packages\/\d+$/.test(u)) return res(200, { import: imp });
    return res(404, {});
  };
}
async function review(cm) {
  const w = await page(server(IMP(cm)));
  w.eval(`Srv.user = ${JSON.stringify({ username: 'doc', role: 'x', perms: ['import:write', 'sets:write'] })}`);
  await w.eval('packagesLoad()'); await w.eval("pkgOpen('1')");
  return w;
}
const lines = w => [...w.document.querySelectorAll('#packageBox .mu')].map(e => e.textContent).filter(t => /defined by:/.test(t));

test('7. package review: the label comes first and the key second; an old staged package without a label shows the key as before', async () => {
  const w = await review([
    { concept: 'pulse-rate', label: 'Pulse rate', owner: { set: 'core-vitals', field: 'hr_bpm' }, users: [{ set: 'x-user', field: 'pulse' }], status: 'ok' },
    { concept: 'bp-sys', owner: { set: 'core-vitals', field: 'sbp' }, users: [], status: 'ok' }]);
  assert.deepEqual(lines(w), ['Pulse rate (pulse-rate) · ok · defined by: core-vitals / hr_bpm · used by 1', 'bp-sys · ok · defined by: core-vitals / sbp · used by 0']);
});
test('8. package review: a hostile label or key is shown as text and creates no element', async () => {
  const w = await review([{ concept: 'k1', label: HOSTILE, owner: null, users: [], status: 'needs-owner' }, { concept: HOSTILE, label: 'Name', owner: null, users: [], status: 'needs-owner' }]);
  assert.equal(w.document.querySelector('#packageBox img'), null);
  assert.ok(lines(w)[0].startsWith(HOSTILE + ' (k1)'));
  assert.ok(lines(w)[1].startsWith('Name (' + HOSTILE + ')'));
});

// trend picker
let n = 0;
const E = (o = {}) => { n++; const d = `2025-0${1 + (n % 9)}-1${n % 9}T08:00:00Z`; return { key: 'observation:' + n, kind: 'observation', kindLabel: 'Value', sourceId: n, caseId: 3, at: d, effectiveAt: d,
  recordedAt: d, status: 'final', by: 'doc', fieldKey: 'v', setSlug: 's1', value: n, unit: 'u', concept: null, contexts: [], scope: 'unmapped', scopeLabel: 'unmapped', ...o }; };
async function trend(events, pinDefs) {
  const w = await page(async () => res(200, { events, total: events.length, limit: 100, offset: 0, hiddenInError: 0, truncated: false }));
  w.eval(`Srv.user = ${JSON.stringify({ username: 'u', role: 'x', perms: ['cases:read'] })}`); w.eval('CASE.patientId = 7');
  if (pinDefs) w.eval(`Object.assign(PIN.defs, ${JSON.stringify(pinDefs)})`);
  await w.eval('longitudinalLoad()');
  return w;
}
const optText = w => [...w.document.querySelectorAll('#lg_trend option')].map(o => o.textContent);
const pick = async (w, v) => { const s = w.document.getElementById('lg_trend'); s.value = v; s.dispatchEvent(new w.Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 30)); };
const ev2 = (o = {}) => [E({ concept: 'lab-a', ...o }), E({ concept: 'lab-a', ...o })];

test('9. trend picker: a loaded set that carries a label for the concept puts the label first; the option value and the chart do not change', async () => {
  const w = await trend(ev2(), { '9:1': { id: 'a', title: 'A', fields: [{ id: 'x', label: 'Albumin result', concept: 'lab-a' }] } });
  assert.deepEqual(optText(w), ['none', 'Albumin result (lab-a) (u) · clinical item']);
  assert.deepEqual([...w.document.querySelectorAll('#lg_trend option')].map(o => o.value), ['', 'c:lab-a|u']);
  await pick(w, 'c:lab-a|u');
  assert.match(w.document.getElementById('lg_chart').getAttribute('aria-label'), /^Trend of Albumin result \(lab-a\) in u, 2 values$/);
});
test('10. trend picker: no loaded set gives a label, so the old wording stays (key alone); the first set in key order wins', async () => {
  const w = await trend(ev2());
  assert.deepEqual(optText(w), ['none', 'lab-a (u) · clinical item']);
  const w2 = await trend(ev2(), { '9:1': { fields: [{ id: 'x', label: 'Second', concept: 'lab-a' }] }, '10:1': { fields: [{ id: 'y', label: 'First by key', concept: 'lab-a' }] } });
  assert.equal(optText(w2)[1], 'First by key (lab-a) (u) · clinical item', "'10:1' sorts before '9:1' as text");
});
test('11. trend picker: a hostile label is escaped; no element is created', async () => {
  const w = await trend(ev2(), { '9:1': { fields: [{ id: 'x', label: HOSTILE, concept: 'lab-a' }] } });
  await pick(w, 'c:lab-a|u');
  assert.equal(w.document.querySelector('#longitudinalBox img'), null);
  assert.equal(optText(w)[1], HOSTILE + ' (lab-a) (u) · clinical item');
  assert.ok(w.document.getElementById('lg_chart').getAttribute('aria-label').startsWith('Trend of ' + HOSTILE + ' (lab-a)'));
});
