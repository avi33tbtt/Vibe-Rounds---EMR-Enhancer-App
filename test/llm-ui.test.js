'use strict';
// Chunk L2: the AI settings panel and the browser-side call, in the real page (jsdom). No server, no database, fake fetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

const KEY = 'sk-ui-SECRET-9876543210';
const wait = ms => new Promise(r => setTimeout(r, ms));
async function page(store = {}, reply) {
  const sent = [];
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) {
      for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
      w.confirm = () => true;
      w.fetch = async (url, o = {}) => {
        if (/openrouter|anthropic/.test(String(url))) {
          sent.push({ url: String(url), headers: o.headers, body: o.body });
          return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: reply || '{"ranked":[]}' } }] }), json: async () => ({ choices: [{ message: { content: reply || '{"ranked":[]}' } }] }) };
        }
        throw new Error('offline');
      };
      // jsdom has no <dialog>.showModal: the test plays the user, who reads the dialog and clicks Send or Cancel.
      w.HTMLDialogElement.prototype.showModal = function () { w.__dlg = this.querySelector('pre').textContent; this.returnValue = w.__choice || 'send'; setTimeout(() => this.dispatchEvent(new w.Event('close')), 0); };
    } });
  await wait(150);
  return { w: dom.window, d: dom.window.document, sent };
}
const set = { vr_llm: JSON.stringify({ provider: 'openrouter', model: 'vendor/m1', key: KEY }) };

test('with no key saved AI is off: the buttons are disabled and the status says why', async () => {
  const { d } = await page();
  assert.match(d.getElementById('aiStatus').textContent, /AI is off/);
  assert.equal(d.querySelector('[data-act=aiRank]').disabled, true);
  assert.ok(d.getElementById('aiSettings'), 'collapsible panel');
  assert.match(d.querySelector('#aiSettings summary').textContent, /AI settings \(OpenRouter\)/);
  assert.equal(d.getElementById('aiKey').type, 'password');
});

test('Save stores provider, model and key in localStorage, clears the box, never shows the key, and turns AI on without sign-in', async () => {
  const { w, d } = await page();
  d.getElementById('aiModel').value = 'vendor/m1'; d.getElementById('aiKey').value = KEY;
  d.querySelector('[data-act=saveSet]').click(); await wait(20);
  assert.deepEqual(JSON.parse(w.localStorage.getItem('vr_llm')), { provider: 'openrouter', model: 'vendor/m1', key: KEY });
  assert.equal(d.getElementById('aiKey').value, '');
  assert.ok(!d.body.textContent.includes(KEY));
  assert.match(d.getElementById('aiStatus').textContent, /AI is on/);
  assert.equal(d.querySelector('[data-act=aiRank]').disabled, false);
});

test('Clear key removes the key but keeps provider and model', async () => {
  const { w, d } = await page(set);
  assert.match(d.getElementById('aiStatus').textContent, /AI is on/);
  d.querySelector('[data-act=clearAiKey]').click(); await wait(20);
  assert.equal(JSON.parse(w.localStorage.getItem('vr_llm')).key, '');
  assert.equal(JSON.parse(w.localStorage.getItem('vr_llm')).model, 'vendor/m1');
  assert.match(d.getElementById('aiStatus').textContent, /AI is off/);
});

test('Generate shows the exact request first; Cancel sends nothing; the key is not in the preview', async () => {
  const { w, d, sent } = await page({ ...set, vr_set: JSON.stringify({ d: false }) });
  d.getElementById('gen_dx').value = 'Pneumonia';
  w.__choice = 'cancel';
  d.getElementById('genBtn').click(); await wait(150);
  assert.ok(w.__dlg.includes('Pneumonia') && w.__dlg.includes('this browser'), w.__dlg);
  assert.ok(!w.__dlg.includes(KEY));
  assert.equal(sent.length, 0, 'nothing sent after Cancel');
});

test('Send posts once to the provider with the key in the header and a whitelisted body', async () => {
  const reply = JSON.stringify({ title: 'Mock set', fields: [{ id: 'a', label: 'A', type: 'text' }] });
  const { w, d, sent } = await page({ ...set, vr_set: JSON.stringify({ d: false }) }, reply);
  d.getElementById('gen_dx').value = 'Pneumonia';
  w.__choice = 'send';
  d.getElementById('genBtn').click(); await wait(300);
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /openrouter\.ai/);
  assert.ok(JSON.stringify(sent[0].headers).includes(KEY));
  assert.ok(!sent[0].body.includes(KEY));
  assert.equal(d.getElementById('genPreview').style.display, 'block');
});

test('a registered patient name typed into the diagnosis is removed before sending', async () => {
  const { w, d, sent } = await page({ ...set, vr_set: JSON.stringify({ d: false }) });
  w.eval("Srv.pts[7]={id:7,name:'Ramesh Thapaliya',mrn:'MRN-0042'}");
  d.getElementById('gen_dx').value = 'Pneumonia in Thapaliya';
  w.__choice = 'cancel';
  d.getElementById('genBtn').click(); await wait(150);
  assert.ok(!w.__dlg.includes('Thapaliya'), w.__dlg);
});

test('Demo mode still works with no key (snake / DKA) and sends nothing', async () => {
  const { w, d, sent } = await page({ vr_set: JSON.stringify({ d: true }) });
  assert.equal(d.getElementById('genBtn').disabled, false);
  d.getElementById('gen_dx').value = 'snake bite';
  d.getElementById('genBtn').click(); await wait(200);
  assert.equal(sent.length, 0);
  assert.equal(d.getElementById('genPreview').style.display, 'block');
});

test('no old server AI calls or admin controls remain in the page', async () => {
  const src = pageHtml();
  assert.ok(!/\/api\/ai\//.test(src));
  assert.ok(!/id="aiAdmin"|id="aiOn"|id="aiHourly"|id="aiDaily"/.test(src));
});
