'use strict';
// Row U3.6a: the Advanced switch hides the developer items. jsdom, fake fetch, no database. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => ({ status: 401, json: async () => ({}) }); w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}
const hidden = (w, sel) => w.document.querySelector(sel).style.display === 'none';

test('off by default: no Codes & FHIR tab, no FHIR Bundle import, no "codes · FHIR" in the header', async () => {
  const w = await page();
  assert.ok(hidden(w, '#navCodes'));
  assert.ok(hidden(w, '#bundleAdv'));
  assert.equal(w.document.getElementById('hdrSub').textContent, 'context-aware · pathways');
  assert.equal(w.document.getElementById('advBtn').getAttribute('aria-pressed'), 'false');
  assert.ok(!/verify: planned/i.test([...w.document.querySelectorAll('nav button')].filter((b) => b.style.display !== 'none').map((b) => b.textContent).join(' ')));
});

test('the Advanced button (through the ACT table) shows them, and a second click hides them again', async () => {
  const w = await page();
  w.document.getElementById('advBtn').click();
  assert.ok(!hidden(w, '#navCodes') && !hidden(w, '#bundleAdv'));
  assert.equal(w.document.getElementById('hdrSub').textContent, 'context-aware · pathways · codes · FHIR');
  assert.equal(w.document.getElementById('advBtn').getAttribute('aria-pressed'), 'true');
  w.document.getElementById('advBtn').click();
  assert.ok(hidden(w, '#navCodes') && hidden(w, '#bundleAdv'));
});

test('switching Advanced off while on the Codes tab returns to the Case tab', async () => {
  const w = await page();
  w.eval('setAdvanced(true)');
  w.document.getElementById('navCodes').click();
  assert.ok(w.document.getElementById('codes').classList.contains('on'));
  w.eval('setAdvanced(false)');
  assert.ok(w.document.getElementById('case').classList.contains('on'));
  assert.ok(!w.document.getElementById('codes').classList.contains('on'));
});

test('nothing is removed: the codes pane, its button and the bundle box are still in the page; only display changes', async () => {
  const w = await page();
  for (const id of ['codes', 'navCodes', 'bundleBox', 'bnd_file', 'packageBox', 'pkg_file']) assert.ok(w.document.getElementById(id), id);
  assert.ok(!hidden(w, '#packageBox') && w.document.getElementById('packageBox').closest('#bundleAdv') === null, 'the package import is not behind Advanced');
});

test('the locked-version tooltip shows the fingerprint only with Advanced on', async () => {
  const w = await page();
  w.eval(`Srv.user = { username: 'n', role: 'nurse', perms: ['cases:read'] };
    CASE = blankCase(); CASE.serverId = 1; CASE.patientId = 1;
    CASE.applied = [{ setId: 'x', version: 1, srvAs: 5, checksum: 'abcdef0123456789abcdef', appliedBy: 'n' }];
    window.resolve = () => ({ title: 'T', fields: [] }); renderApplied()`);
  const title = () => w.document.querySelector('#appliedChips .chip').title;
  assert.equal(title(), 'Locked version v1, applied by n');
  w.eval('setAdvanced(true)');
  assert.equal(title(), 'Locked version v1, fingerprint abcdef012345, applied by n');
});

test('Advanced lives in the page only: nothing in storage, no request', async () => {
  const w = await page();
  const before = w.localStorage.length;
  let calls = 0; w.fetch = async () => { calls++; return { status: 401, json: async () => ({}) }; };
  w.eval('setAdvanced(true); setAdvanced(false)');
  assert.equal(w.localStorage.length, before);
  assert.equal(w.sessionStorage.length, 0);
  assert.equal(calls, 0);
});
