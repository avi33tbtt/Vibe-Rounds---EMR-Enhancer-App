'use strict';
// Row U3.3c3: the first-run card inside the "No case is open" message on the Case screen. Fake fetch, jsdom, no database.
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
const panel = (w) => w.document.getElementById('encPanel');
const as = (w, perms) => w.eval(`Srv.user = ${JSON.stringify({ username: 'u', role: 'x', perms })}; CASE = blankCase(); renderEncounter()`);

test('server, no case open: the old sentence is kept and the card adds the button (no repeated sentence)', async () => {
  const w = await page();
  as(w, ['cases:write']);
  assert.match(panel(w).textContent, /No case is open\. Cases belong to registered patients: open one from Patients or the Cases tab\. Nothing entered here is stored\./);
  const c = panel(w).querySelector('.first-run');
  assert.ok(c);
  assert.equal(c.querySelector('button').getAttribute('data-act'), 'goPatients');
  assert.equal(c.querySelectorAll('div').length, 0, 'no second sentence next to the button');
});

test('the admin sample note and the no-permission sentence', async () => {
  const w = await page();
  as(w, ['cases:write', 'sample:load']);
  assert.match(panel(w).querySelector('.first-run').textContent, /Load the sample \(synthetic\)/);
  as(w, ['cases:read']);
  const c = panel(w).querySelector('.first-run');
  assert.equal(c.querySelector('button'), null);
  assert.match(c.textContent, /Your role cannot open cases\./);
});

test('once a case is open the card is gone; the demo-fields line is byte-unchanged', async () => {
  const w = await page();
  as(w, ['cases:write']);
  w.eval('CASE.serverId = 9; CASE.patientId = 5; renderEncounter()');
  assert.equal(panel(w).querySelector('.first-run'), null);
  w.eval('Srv.user = null; CASE = blankCase(); renderEncounter()');
  // since U3.6b2 the demo line ends with the primary button, so the sentence is compared by its start (the card after it is covered by demo-fields-primary)
  assert.ok(panel(w).innerHTML.startsWith('<span class="mu">These fields are for practice only. To record a real case, open one from <a href="#" data-act="goPatients">Patients</a>.</span>'));
});

test('a click on the button reaches the Patients tab', async () => {
  const w = await page();
  as(w, ['cases:write']);
  panel(w).querySelector('.first-run button').click();
  assert.ok(w.document.querySelector('[data-t=patients]').classList.contains('on'));
});
