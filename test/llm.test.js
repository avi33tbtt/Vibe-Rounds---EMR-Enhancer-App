'use strict';
// Chunk L1: the browser LLM module (modules/91-llm.js) and the browser copy of deid.js. Pure functions and a fake fetch; no network, no database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const L = require('../modules/91-llm.js');
const D = require('../deid');

const KEY = 'sk-test-SECRET-123';
const cfgOf = (o = {}) => L.readConfig({ provider: 'openrouter', key: KEY, model: 'vendor/model-1', ...o });
const reply = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const OK = { choices: [{ message: { content: '{"id":"x"}' } }] };

test('readConfig: says in words what is missing; model and address are checked', () => {
  assert.match(L.readConfig({ provider: 'openrouter', model: 'a/b' }).problem, /No API key/);
  assert.match(L.readConfig({ key: 'k' }).problem, /No model/);
  assert.match(L.readConfig({ key: 'k', model: 'bad model!' }).problem, /may only contain/);
  assert.match(L.readConfig({ key: 'k', model: 'a/b', provider: 'x' }).problem, /openrouter or anthropic/);
  assert.match(L.readConfig({ key: 'k', model: 'a/b', baseUrl: 'http://evil.test' }).problem, /https/);
  const c = cfgOf(); assert.equal(c.configured, true); assert.equal(c.baseUrl, 'https://openrouter.ai/api/v1');
  assert.equal(cfgOf({ provider: 'anthropic' }).baseUrl, 'https://api.anthropic.com');
});

test('validatePayload: whitelist only; unknown keys, long text and bad ids are refused', () => {
  assert.match(L.validatePayload('gen', { diagnosis: 'DKA', patient: 'x' }).error, /Not allowed.*patient/);
  assert.match(L.validatePayload('gen', { diagnosis: ' ' }).error, /diagnosis is required/i);
  assert.match(L.validatePayload('gen', { diagnosis: 'x'.repeat(201) }).error, /too long/);
  assert.match(L.validatePayload('gen', { diagnosis: 'DKA', systems: ['cpt'] }).error, /systems must be/);
  assert.deepEqual(L.validatePayload('gen', { diagnosis: ' DKA ', systems: ['loinc', 'loinc'] }).value, { diagnosis: 'DKA', systems: ['loinc'] });
  assert.match(L.validatePayload('rank', { diagnosis: 'DKA', candidates: [] }).error, /nothing to rank/);
  assert.match(L.validatePayload('rank', { diagnosis: 'DKA', candidates: [{ type: 'element', id: 'bad id!', title: 't' }] }).error, /plain id/);
  assert.match(L.validatePayload('rank', { diagnosis: 'DKA', candidates: [{ type: 'element', id: 'a', title: 't', extra: 1 }] }).error, /plain id/);
  assert.ok(L.validatePayload('rank', { diagnosis: 'DKA', candidates: [{ type: 'pathway', id: 'a', title: 't' }] }).value);
  assert.match(L.validatePayload('nope', {}).error, /kind/);
});

test('prepare: de-identifies, builds the exact request, and the preview never holds the key', () => {
  const p = L.prepare('gen', { diagnosis: 'DKA, Mr Sharma, born 12/03/1980, mrn: AB12345', systems: ['loinc'] }, cfgOf());
  assert.equal(p.ok, true);
  const shown = JSON.stringify(p.shown);
  assert.ok(!shown.includes(KEY) && !shown.includes('Bearer'), 'no key in the preview');
  assert.ok(!p.rq.body.includes('Sharma') && !p.rq.body.includes('AB12345') && !p.rq.body.includes('1980'), 'identifiers removed from the body');
  assert.ok(p.counts.name >= 1 && p.counts.date >= 1 && p.counts.id >= 1);
  assert.ok(p.shown.redactions.length >= 3);
  assert.match(p.shown.url, /openrouter\.ai\/api\/v1\/chat\/completions$/);
  assert.match(p.rq.body, /"max_tokens":3000/);
});

test('prepare: refuses when not configured, or when only identifiers were typed; a registered name is caught exactly', () => {
  assert.match(L.prepare('gen', { diagnosis: 'DKA' }, L.readConfig({})).message, /No API key/);
  assert.match(L.prepare('gen', { diagnosis: 'Mr Sharma' }, cfgOf()).message, /diagnosis is empty/);
  const known = D.buildKnown([{ name: 'Kamala Thapa', mrn: 'ZX-9001' }]);
  const p = L.prepare('gen', { diagnosis: 'sepsis in kamala', instructions: 'for ZX-9001' }, cfgOf(), known);
  assert.ok(p.ok && !/kamala/i.test(p.rq.body) && !p.rq.body.includes('ZX-9001'));
});

test('buildRequest: OpenRouter and Anthropic shapes; Anthropic carries the browser-access header', () => {
  const g = { diagnosis: 'DKA', systems: [] };
  const o = L.buildRequest(cfgOf(), 'gen', g, 'vendor/model-1');
  assert.equal(o.authName, 'Authorization'); assert.ok(JSON.parse(o.body).messages.length === 2);
  const a = L.buildRequest(cfgOf({ provider: 'anthropic' }), 'gen', g, 'claude-x');
  assert.equal(a.authName, 'x-api-key'); assert.equal(a.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.ok(JSON.parse(a.body).system.includes('Return ONLY valid JSON'));
  assert.ok(!JSON.stringify(a).includes(KEY) && !JSON.stringify(o).includes(KEY));
  assert.match(L.genPrompt([]), /do NOT include codes/);
  assert.match(L.genPrompt(['loinc']), /Allowed systems ONLY: loinc/);
});

test('run: sends exactly the prepared request with the key only in the header, once; returns the text', async () => {
  const seen = [];
  const fetch = async (url, o) => { seen.push({ url, o }); return new Response(JSON.stringify(OK), { status: 200 }); };
  const p = L.prepare('gen', { diagnosis: 'DKA' }, cfgOf({ fetch }));
  const r = await L.run(p);
  assert.equal(r.text, '{"id":"x"}'); assert.equal(seen.length, 1);
  assert.equal(seen[0].o.headers.Authorization, 'Bearer ' + KEY);
  assert.equal(seen[0].o.body, p.rq.body); assert.equal(seen[0].o.credentials, 'omit'); assert.equal(seen[0].o.redirect, 'error');
  const an = L.prepare('gen', { diagnosis: 'DKA' }, cfgOf({ provider: 'anthropic', fetch: reply(200, { content: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }] }) }));
  assert.equal((await L.run(an)).text, 'AB');
});

test('run: provider errors become plain sentences and never echo the provider body or the key', async () => {
  const go = async (fetch, o) => L.run(L.prepare('gen', { diagnosis: 'DKA' }, cfgOf({ fetch, ...o })));
  await assert.rejects(go(reply(401, { error: 'bad key ' + KEY })), e => e.llmCode === 'provider_error' && /HTTP 401/.test(e.message) && /Check the API key/.test(e.message) && !e.message.includes(KEY));
  await assert.rejects(go(reply(500, 'oops')), e => /HTTP 500/.test(e.message));
  await assert.rejects(go(reply(200, 'not json')), e => e.llmCode === 'provider_bad_reply' && /not valid JSON/.test(e.message));
  await assert.rejects(go(reply(200, { choices: [] })), e => /had no text/.test(e.message));
  await assert.rejects(go(reply(200, 'x'.repeat(200001))), e => /too large/.test(e.message));
  await assert.rejects(go(async () => { throw new TypeError('Failed to fetch'); }), e => e.llmCode === 'provider_unreachable' && /CORS|security policy/.test(e.message));
  await assert.rejects(go((u, o) => new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))), { timeoutMs: 20 }),
    e => e.llmCode === 'provider_timeout' && /within \d+ seconds/.test(e.message));
  await assert.rejects(L.run({ ok: false }), e => e.llmCode === 'not_prepared');
});

test('parseModelJson: plain, fenced, and wrapped in a sentence; junk says nothing was changed', () => {
  assert.deepEqual(L.parseModelJson('{"a":1}').value, { a: 1 });
  assert.deepEqual(L.parseModelJson('```json\n{"a":2}\n```').value, { a: 2 });
  assert.deepEqual(L.parseModelJson('Here you go: {"a":3} Hope it helps.').value, { a: 3 });
  const bad = L.parseModelJson('no json here'); assert.equal(bad.ok, false); assert.match(bad.message, /Nothing was changed/);
});

test('the page loads deid.js and the LLM module as globals, with no script error; the module stores nothing', () => {
  const { pageHtml, pageSource } = require('./html');
  const errors = [];
  const { VirtualConsole } = require('jsdom'); const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = async () => new Response('{}', { status: 401 }); } });
  assert.deepEqual(errors, []);
  assert.equal(dom.window.eval('typeof EmrDeid.scrub'), 'function');
  assert.equal(dom.window.eval('typeof EMR_LLM.prepare'), 'function');
  assert.equal(dom.window.eval("EmrDeid.scrub('Mr Sharma 12/03/1980').text"), '[NAME] [DATE]');
  const src = fs.readFileSync(path.join(__dirname, '..', 'modules', '91-llm.js'), 'utf8');
  assert.ok(!/localStorage|sessionStorage|document\.|innerHTML/.test(src), 'no storage and no DOM in the module');
  assert.ok(pageSource().includes('EMR_LLM'));
});

test('the server hands out the one deid.js to the browser and allows the two AI providers in connect-src', async () => {
  const { createApp } = require('../app');
  const app = createApp({ query: async () => ({ rows: [] }) }, { quiet: true });
  const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/deid.js`, { headers: { 'x-emr': '1' } });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), fs.readFileSync(path.join(__dirname, '..', 'deid.js'), 'utf8'));
    const csp = res.headers.get('content-security-policy');
    assert.match(csp, /connect-src [^;]*https:\/\/openrouter\.ai/); assert.match(csp, /connect-src [^;]*https:\/\/api\.anthropic\.com/);
  } finally { await new Promise(r => srv.close(r)); }
});
