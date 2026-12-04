'use strict';
// Row U4.2c3: modules/97-sample-load.js with a FAKE api. No database, no server.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'modules', '97-sample-load.js'), 'utf8');
const M = vm.runInNewContext(src + '\nEMR_SAMPLE', {});
// Objects made inside the vm have another Object prototype; a JSON round trip makes them comparable.
const EMR_SAMPLE = { run: async (api, log) => JSON.parse(JSON.stringify(await M.run(api, log))) };
const P = (id, kind, slug, o = {}) => ({ id, kind, slug, ready: true, status: 'staged', row_version: 1, blockers: [], ...o });
// A fake server: records calls; `proposals` is what staging returns; `pathwayReply` is what accept-pathway says.
function fake({ proposals, stage = 201, pathwayReply = { status: 409, body: { error: 'member_not_published' } }, setReply = { status: 200, body: {} } }) {
  const calls = [];
  const api = async (m, p, b) => {
    calls.push([m, p, b]);
    if (p === '/api/sample/package') return { status: 200, body: { info: {}, bundle: { x: 1 } } };
    if (p === '/api/import/packages') return stage === 201 ? { status: 201, body: { import: { id: 7, proposals } } } : { status: 409, body: { error: 'already_staged', importId: 7 } };
    if (p === '/api/import/packages/7') return { status: 200, body: { import: { id: 7, proposals } } };
    if (p.endsWith('/accept-pathway')) return pathwayReply;
    if (p.endsWith('/accept')) return setReply;
    return { status: 404, body: {} };
  };
  return { api, calls };
}
const STD = [P(1, 'set', 'a'), P(2, 'set', 'b'), P(3, 'pathway', 'dm', { row_version: 4 })];

test('1. happy path before review: sets accepted, pathway waiting, nothing published', async () => {
  const f = fake({ proposals: STD });
  const r = await EMR_SAMPLE.run(f.api);
  assert.deepEqual(r, { staged: true, sets: 2, pathways: 0, waiting: ['dm'], skipped: [], failed: null });
  assert.ok(f.calls.every(([, p]) => !/publish|approve|submit/.test(p)));
  assert.equal(JSON.stringify(f.calls.find(([, p]) => p === '/api/import/package-proposals/3/accept-pathway')[2]), '{"rowVersion":4}');
});

test('2. sets go before pathways, and the bundle sent is exactly the one the route returned', async () => {
  const f = fake({ proposals: [STD[2], STD[0], STD[1]] });
  await EMR_SAMPLE.run(f.api);
  const order = f.calls.map(([, p]) => p).filter((p) => p.includes('proposals'));
  assert.deepEqual(order, ['/api/import/package-proposals/1/accept', '/api/import/package-proposals/2/accept', '/api/import/package-proposals/3/accept-pathway']);
  assert.deepEqual(f.calls.find(([, p]) => p === '/api/import/packages')[2], { x: 1 });
});

test('3. repeat run: already staged is re-read; accepted proposals count and are not posted again', async () => {
  const f = fake({ stage: 409, proposals: [P(1, 'set', 'a', { status: 'accepted' }), P(2, 'set', 'b', { status: 'accepted' }), P(3, 'pathway', 'dm', { status: 'accepted' })] });
  const r = await EMR_SAMPLE.run(f.api);
  assert.deepEqual(r, { staged: false, sets: 2, pathways: 1, waiting: [], skipped: [], failed: null });
  assert.equal(f.calls.filter(([m]) => m === 'POST').length, 1);   // only the staging post
});

test('4. after review the pathway is accepted', async () => {
  const f = fake({ proposals: STD, pathwayReply: { status: 200, body: { pathwayId: 9 } } });
  const r = await EMR_SAMPLE.run(f.api);
  assert.equal(r.pathways, 1);
  assert.deepEqual(r.waiting, []);
});

test('5. a proposal with blockers is skipped with codes only; a refused accept is skipped with its code', async () => {
  const f = fake({ proposals: [P(1, 'set', 'a', { ready: false, blockers: [{ code: 'checksum', message: 'secret words' }] }), P(2, 'set', 'b')], setReply: { status: 422, body: { error: 'invalid_set', message: 'server prose' } } });
  const r = await EMR_SAMPLE.run(f.api);
  assert.deepEqual(r.skipped, [{ kind: 'set', slug: 'a', codes: ['checksum'] }, { kind: 'set', slug: 'b', codes: ['invalid_set'] }]);
  assert.ok(!JSON.stringify(r).includes('server prose') && !JSON.stringify(r).includes('secret words'));
});

test('6. a failed read or stage stops with a step and a code; hostile slug and code stay short data', async () => {
  const a = await EMR_SAMPLE.run(async () => ({ status: 403, body: { error: 'forbidden' } }));
  assert.deepEqual(a.failed, { step: 'read', code: 'forbidden' });
  const evil = '<img src=x onerror=alert(1)>' + 'z'.repeat(300);
  const f = fake({ proposals: [P(1, 'set', evil)], setReply: { status: 500, body: { error: evil } } });
  const r = await EMR_SAMPLE.run(f.api);
  assert.ok(r.skipped[0].slug.length <= 80 && r.skipped[0].codes[0].length <= 60);
  assert.equal(typeof r.skipped[0].slug, 'string');
});

test('7. the module makes no request itself and touches no browser storage', () => {
  const code = src.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.doesNotMatch(code, /\bfetch\(|localStorage|sessionStorage|innerHTML|document\.|window\.|\beval\(|new Function/);
});
