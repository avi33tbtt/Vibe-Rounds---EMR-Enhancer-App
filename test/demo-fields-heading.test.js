'use strict';
// Row U3.6b1: the demo patient fields sit under a named secondary heading. jsdom, fake fetch, no database.
// Prototype. Synthetic data only. Not for clinical use.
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

test('the heading is inside the legacy box and hides with it', async () => {
  const w = await page();
  const box = w.document.getElementById('legacyPt');
  const head = box.querySelector('#legacyHead');
  assert.ok(head);
  assert.match(head.textContent, /^Practice details, not a registered patient$/);
  w.eval(`Srv.user = { username: 'u', role: 'x', perms: ['cases:write'] }; CASE = blankCase(); CASE.serverId = 1; CASE.patientId = 5; renderEncounter()`);
  assert.equal(box.style.display, 'none');
});

test('a case with no patient shows the new sentence and the link', async () => {
  const w = await page();
  w.eval(`CASE = blankCase(); renderEncounter()`);
  const p = w.document.getElementById('encPanel');
  // since U3.6b2 the sentence is followed by the primary button, so it is compared by its start
  assert.ok(p.textContent.startsWith('These fields are for practice only. To record a real case, open one from Patients.'));
  assert.equal(p.querySelector('a').getAttribute('data-act'), 'goPatients');
});

test('field ids and actions are unchanged', async () => {
  const w = await page();
  for (const id of ['p_name', 'p_mrn', 'p_age', 'p_sex']) {
    const el = w.document.getElementById(id);
    assert.ok(el, id);
    assert.equal(el.getAttribute('data-act'), 'savePatient');
  }
});
