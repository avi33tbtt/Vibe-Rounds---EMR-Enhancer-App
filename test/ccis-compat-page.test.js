'use strict';
// Row U1.5c: the "Before you run" block in the case screen. Real page (jsdom) + real server + PostgreSQL.
// A stand-in CCIS command prints chosen sentences, so this test needs no CCIS checkout. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { setup, PW } = require('./helpers');
const { buildChain, BUNDLE_FILE } = require('./studio-chain');

const SECRET = 'compat-page-secret-compat-page-secret-12';
const BAD = '<img src=x onerror="window.__pwned=1"> & "quotes"';
const OBS = [['core-vitals', 'hr', 78, '2026-03-10T09:00:00Z']];
let env, dir, chain, pid, pid2;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what) { for (let i = 0; i < 150; i++) { if (await fn()) return; await wait(30); } throw new Error('timed out: ' + what); }

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u15c-page-'));
  const cli = path.join(dir, 'ccis-cli.js');
  fs.writeFileSync(cli, `console.log(JSON.stringify({ entries: [], banners: [], sentences: ['This case has no recorded creatinine, so kidney-function results will say Needs data.', ${JSON.stringify(BAD)}] }));\n`);
  env = await setup({ contextSecret: SECRET, ccisPath: dir, ccisBundleFile: BUNDLE_FILE });
  chain = await buildChain(env, { obs: OBS, outDir: path.join(dir, 'out'), name: 'Page Person One', mrn: 'U15CP-0001' });
  pid = (await env.pool.query('SELECT patient_id FROM clinical_cases WHERE id = $1', [chain.caseId])).rows[0].patient_id;
  const p2 = await chain.doctor.post('/api/patients', { name: 'Page Person Two', mrn: 'U15CP-0002', dob: '1980-01-01', sex: 'F' });
  pid2 = p2.body.patient.id;
  assert.equal((await chain.doctor.post(`/api/patients/${pid2}/cases`, { title: 'Second case' })).status, 201);
});
test.after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await env.close(); });

async function openPage(user) {
  const jar = {};
  const dom = await JSDOM.fromURL(env.base + '/', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      w.confirm = () => true;
      w.fetch = async (p, o = {}) => {
        const res = await fetch(env.base + p, { ...o, headers: { ...(o.headers || {}), ...(jar.c ? { cookie: jar.c } : {}) } });
        const sc = res.headers.get('set-cookie'); if (sc) jar.c = sc.startsWith('sid=;') ? '' : sc.split(';')[0];
        return res;
      };
    } });
  const w = dom.window, d = w.document;
  const ui = { w, d, $: id => d.getElementById(id),
    async open(patientId) { await w.ptOpenCase(patientId); await until(() => w.eval('!!CASE.serverId && CASE.notesOk === true'), 'case open'); await until(() => w.eval('CCIS.caseId === CASE.serverId'), 'ccis loaded'); await wait(80); },
    async close() { await wait(200); w.close(); } };
  await until(() => w.eval('typeof Srv') === 'object', 'page ready'); await wait(100);
  ui.$('lg_u').value = user; ui.$('lg_p').value = PW; await w.srvLogin(); await until(() => w.eval('Srv.user'), 'login');
  return ui;
}

test('a doctor sees "Before you run", checks the case and reads the sentences; markup in a sentence stays text', async () => {
  const a = await openPage('doctor1'); await a.open(pid);
  assert.notEqual(a.$('ccisPre').style.display, 'none');
  assert.match(a.$('ccisPre').textContent, /Before you run/); assert.match(a.$('ccisPre').textContent, /not advice/);
  assert.equal(a.$('ccisPreList').children.length, 0, 'nothing is asked until the button is pressed');
  a.$('ccis_pre_btn').click();
  await until(() => a.$('ccisPreList').children.length === 2, 'sentences shown');
  const t = a.$('ccisPreList').textContent;
  assert.match(t, /no recorded creatinine/); assert.ok(t.includes(BAD), 'visible as typed');
  assert.equal(a.$('ccisPreList').querySelector('img, script'), null); assert.equal(a.w.__pwned, undefined);
  await a.close();
});
test('opening another case clears the sentences of the first (a check belongs to its case)', async () => {
  const a = await openPage('doctor1'); await a.open(pid);
  a.$('ccis_pre_btn').click(); await until(() => a.$('ccisPreList').children.length === 2, 'sentences shown');
  await a.open(pid2);
  assert.equal(a.$('ccisPreList').children.length, 0); assert.equal(a.$('ccis_pre_info').textContent, '');
  await a.close();
});
test('a nurse can see imported runs but gets no "Before you run" block (the route is for admin and doctor)', async () => {
  const a = await openPage('nurse1'); await a.open(pid);
  assert.notEqual(a.$('ccisBox').style.display, 'none');
  assert.equal(a.$('ccisPre').style.display, 'none');
  await a.close();
});
test('when the server is not set up the page shows the one-sentence reason, not a result', async () => {
  const { createApp } = require('../app');
  const server = createApp(env.appPool, { quiet: true, contextSecret: SECRET }).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const saved = env.base; env.base = `http://127.0.0.1:${server.address().port}`;
  try {
    const a = await openPage('doctor1'); await a.open(pid);
    a.$('ccis_pre_btn').click(); await until(() => /CCIS_PATH/.test(a.$('ccis_pre_info').textContent), 'reason shown');
    assert.equal(a.$('ccisPreList').children.length, 0);
    await a.close();
  } finally { env.base = saved; await new Promise(r => server.close(r)); }
});
