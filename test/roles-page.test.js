'use strict';
// Row U3.6c2: the plain role names on screen (header and notes signer line). jsdom, fake fetch, no database.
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
const who = (w, role) => w.eval(`Srv.user = ${JSON.stringify({ username: 'u1', role, perms: [] })}; renderWho()`);

test('the header and the notes line show the plain name', async () => {
  const w = await page();
  who(w, 'informatician');
  assert.match(w.document.getElementById('who').textContent, /^u1 \(Clinical informatics reviewer\)/);
  assert.equal(w.eval('Srv.user.role'), 'informatician', 'the stored id is unchanged');
  w.eval('renderNotes()');
  assert.match(w.document.getElementById('n_who').textContent, /^u1 \(Clinical informatics reviewer\), from your sign-in/);
});

test('a hostile role stays text', async () => {
  const w = await page();
  who(w, '<img src=x onerror=window.pwn=1>');
  assert.equal(w.document.getElementById('who').querySelector('img'), null);
  assert.equal(w.pwn, undefined);
});

test('the module is loaded before the page uses it', async () => {
  const w = await page();
  assert.equal(w.eval('typeof EMR_ROLES.label'), 'function');
});
