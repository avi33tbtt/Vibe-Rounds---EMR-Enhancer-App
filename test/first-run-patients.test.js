'use strict';
// Row U3.3c4: the first-run pointer under "No patients found." Fake fetch, jsdom, no database.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async (u) => (u === '/api/me' ? { status: 401, json: async () => ({}) } : { status: 200, json: async () => ({ patients: [] }) }); w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}
const list = (w) => w.document.getElementById('ptList');
const card = (w) => list(w).querySelector('.first-run');
const load = async (w, perms, setup = '') => {
  w.eval(`Srv.user = ${JSON.stringify({ username: 'u', role: 'x', perms })}; ${setup}`);
  await w.eval('ptLoad()');
};

test('empty, unfiltered list: the old sentence and the Register a patient button', async () => {
  const w = await page();
  await load(w, ['patients:read', 'patients:register']);
  assert.match(list(w).textContent, /^No patients found\./);
  const b = card(w).querySelector('button');
  assert.equal(b.getAttribute('data-act'), 'ptToggleForm');
  assert.equal(b.textContent, 'Register a patient');
});

test('only with the register permission does it have a button (cases:write does not count)', async () => {
  const w = await page();
  await load(w, ['patients:read', 'cases:write']);
  assert.ok(card(w));
  assert.equal(card(w).querySelector('button'), null);
  assert.match(list(w).textContent, /No patients found\./);
});

test('not shown when a search or show archived is in use', async () => {
  const w = await page();
  await load(w, ['patients:read', 'patients:register'], 'document.getElementById("ptQ").value = "zzz";');
  assert.match(list(w).textContent, /No patients found\./);
  assert.equal(card(w), null);
  await load(w, ['patients:read', 'patients:register'], 'document.getElementById("ptQ").value = ""; document.getElementById("ptArch").checked = true;');
  assert.equal(card(w), null);
});

test('hostile search text stays text', async () => {
  const w = await page();
  await load(w, ['patients:read', 'patients:register'], 'document.getElementById("ptQ").value = "<img src=x onerror=alert(1)>";');
  assert.equal(list(w).querySelector('img'), null);
  assert.equal(card(w), null);
});

test('the button opens the registration form', async () => {
  const w = await page();
  await load(w, ['patients:read', 'patients:register']);
  card(w).querySelector('button').click();
  assert.notEqual(w.document.getElementById('ptForm').style.display, 'none');
});
