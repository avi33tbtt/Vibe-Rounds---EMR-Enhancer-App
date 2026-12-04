'use strict';
// Row U4.2c4: "Load the sample (synthetic)" on the package import screen. Fake fetch, jsdom, no database.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function page(fetchImpl) {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = fetchImpl; w.confirm = () => true; } });
  await new Promise((r) => setTimeout(r, 150));
  return dom.window;
}
const res = (status, body) => ({ status, json: async () => body });
const as = (w, perms) => w.eval(`Srv.user = ${JSON.stringify({ username: 'u', role: 'x', perms })}`);
const sleep = (n = 60) => new Promise((r) => setTimeout(r, n));
const P = (id, kind, slug, o = {}) => ({ id, kind, slug, ready: true, status: 'staged', row_version: 1, blockers: [], ...o });
const ADMIN = ['import:write', 'sets:write', 'sample:load'];

function server({ proposals, sampleStatus = 200, setReply }) {
  const calls = [];
  const f = async (u, opt) => {
    if (u === '/api/me') return res(401, {});
    const m = (opt && opt.method) || 'GET';
    calls.push(m + ' ' + u);
    if (u === '/api/sample/package') return sampleStatus === 200 ? res(200, { info: {}, bundle: { x: 1 } }) : res(sampleStatus, { error: 'forbidden', message: 'server prose' });
    if (m === 'POST' && u === '/api/import/packages') return res(201, { import: { id: 5, proposals } });
    if (m === 'POST' && u.endsWith('/accept-pathway')) return res(409, { error: 'member_not_published' });
    if (m === 'POST') return setReply || res(200, {});
    if (u === '/api/import/packages') return res(200, { imports: [] });
    return res(404, {});
  };
  return { calls, f };
}
const box = (w) => w.document.getElementById('packageBox');
const btn = (w) => w.document.querySelector('[data-act=pkgSample]');
const STD = [P(1, 'set', 'a'), P(2, 'set', 'b'), P(3, 'pathway', 'dm')];

test('1. the button is shown to admin only (sample:load), not to a doctor with import:write', async () => {
  const w = await page(server({ proposals: STD }).f);
  as(w, ['import:write', 'sets:write']); w.eval('renderPackages()');
  assert.equal(btn(w), null);
  as(w, ADMIN); w.eval('renderPackages()');
  assert.ok(btn(w));
  assert.match(box(w).textContent, /Sample data, synthetic/);
  assert.match(box(w).textContent, /Two reviewers must approve them/);
});

test('2. a click stages, accepts the sets, and shows counts with the pathways waiting', async () => {
  const s = server({ proposals: STD });
  const w = await page(s.f);
  as(w, ADMIN); w.eval('renderPackages()');
  btn(w).click(); await sleep(200);
  assert.deepEqual(s.calls.filter((c) => c.startsWith('POST')), ['POST /api/import/packages', 'POST /api/import/package-proposals/1/accept', 'POST /api/import/package-proposals/2/accept', 'POST /api/import/package-proposals/3/accept-pathway']);
  assert.match(box(w).textContent, /2 set\(s\) accepted as drafts · 0 pathway\(s\) accepted · 1 pathway\(s\) waiting for their sets to be published: dm/);
  assert.ok(!s.calls.some((c) => /publish|approve|submit/.test(c)));
});

test('3. a failed read shows a step and a code, never the server text', async () => {
  const w = await page(server({ proposals: STD, sampleStatus: 403 }).f);
  as(w, ADMIN); w.eval('renderPackages()');
  btn(w).click(); await sleep(150);
  assert.match(box(w).textContent, /could not be loaded \(read: forbidden\)/);
  assert.doesNotMatch(box(w).textContent, /server prose/);
});

test('4. hostile slug and code stay text: no element, no handler', async () => {
  const evil = '<img src=x onerror=alert(1)>';
  const w = await page(server({ proposals: [P(1, 'set', evil)], setReply: res(422, { error: evil }) }).f);
  as(w, ADMIN); w.eval('renderPackages()');
  btn(w).click(); await sleep(200);
  assert.equal(box(w).querySelectorAll('img').length, 0);
  assert.ok(box(w).textContent.includes(evil.slice(0, 20)));
  assert.match(box(w).textContent, /was not accepted/);
});

test('5. the button is disabled while it works, and a second click does nothing', async () => {
  const s = server({ proposals: STD });
  const w = await page(s.f);
  as(w, ADMIN); w.eval('renderPackages()');
  btn(w).click(); btn(w) && btn(w).click(); await sleep(250);
  assert.equal(s.calls.filter((c) => c === 'POST /api/import/packages').length, 1);
});
