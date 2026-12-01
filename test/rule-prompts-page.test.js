'use strict';
// Task D22: the rule prompts panel in the case screen (modules/83-rule-prompts.js). Real page (jsdom) + real server + PostgreSQL. Needs PostgreSQL (TEST_DATABASE_URL, a scratch database). Prototype. Synthetic data only. Not for clinical use.
// Fixtures as in rule-pack-review.test.js: a package pathway and a synthetic data-quality pack, pinned and reviewed through the real routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');
const { setup, client, reviewers, PW } = require('./helpers');

const SECRET = 'test-secret-test-secret-test-secret-1234';
let env, C, R, seq = 0;
test.before(async () => { env = await setup({ contextSecret: SECRET, contextNow: () => new Date('2026-11-29T08:00:00.000Z') }); C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href); R = await reviewers(env.base); });
test.after(async () => { await env.close(); });

const as = async user => { const c = client(env.base); assert.equal((await c.login(user)).status, 200); return c; };
const art = doc => ({ checksum: C.checksumOf(C.canonicalize(doc).text), document: doc });
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }] };
const el = (id, concept, fid) => ({ manifest: man(id, 'contextual-element', 'Alpha'), intent: { purpose: 'Record information.' }, provenance: { origin: 'x', basis: 'Synthetic basis.' },
  fields: [{ key: 'f', label: 'Field', type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc(concept), 'x-emrFieldId': fid }] });
const pw = (id, ...ids) => ({ manifest: man(id, 'pathway', 'Run test path'), scope: 'Scope.', elements: ids.map(i => ({ id: i, type: 'contextual-element', range: '0.1.0' })), stages: [],
  entryForm: { sections: [{ id: 'main', label: 'Main', items: ids.map(i => ({ kind: 'element', element: i })) }] }, contexts: [{ id: 'ctx', label: 'Context', elements: ids }] });
const T = (id, expect, enables) => ({ id, rule: 'gapRule', fixture: 'gap-' + id, synthetic: true, enables: enables.map(parameter => ({ parameter, testOnly: true })), expect });
const PACK = { manifest: man('t.dq-pack', 'rule-pack', 'Synthetic data-quality pack'), class: 'data-quality', scope: { pathways: [{ id: 't.pathway', type: 'pathway', version: '0.1.0' }] },
  inputs: [{ id: 'recA', concept: 'pulse-rate', read: 'latest' }, { id: 'recB', concept: 'pulse-rate', read: 'latest' }],
  parameters: [{ id: 'gap', label: 'Longest gap between records', kind: 'interval', units: ['d'], enabledByDefault: false, suppliedBy: 'Local clinician' }],
  rules: [{ id: 'missingRule', kind: 'missing', severity: 'info', message: { template: 'No {concept} record was found.' }, when: { op: 'not', args: [{ op: 'is-present', args: [{ ref: 'input', id: 'recA' }] }] } },
    { id: 'gapRule', kind: 'stale', severity: 'info', message: { template: 'The {concept} records are further apart than {parameter}.' },
    when: { op: 'gt', args: [{ op: 'time-diff', args: [{ ref: 'input', id: 'recA' }, { ref: 'input', id: 'recB' }] }, { ref: 'parameter', id: 'gap' }] } }],
  tests: [{ id: 'mfires', rule: 'missingRule', fixture: 'm-fires', synthetic: true, enables: [], expect: 'fires' }, { id: 'mquiet', rule: 'missingRule', fixture: 'm-quiet', synthetic: true, enables: [], expect: 'does-not-fire' }, { id: 'mna', rule: 'missingRule', fixture: 'm-na', synthetic: true, enables: [], expect: 'not-evaluated' }, T('fires', 'fires', ['gap']), T('quiet', 'does-not-fire', ['gap']), T('off', 'not-evaluated', []), T('na', 'not-evaluated', ['gap'])],
  provenance: { origin: 'Synthetic', basis: 'Synthetic basis for tests.' }, sourceNote: 'Synthetic demo content.' };

// pathway published, rule pack accepted and pinned; decision 'approve', 'reject' or null (left unreviewed); a case with the pathway applied. Returns { caseId, pathwayId }.
async function fixture(decision) {
  const tag = 'rr' + (++seq), d = await as('doctor1'), admin = await as('admin1');
  const st = await d.post('/api/import/packages', { format: 'ccis-package-bundle/1', artefacts: [TERMS, el(tag + '.a', 'pulse-rate', 'hr_bpm'), pw(tag + '.path', tag + '.a')].map(art) });
  assert.equal(st.status, 201, JSON.stringify(st.body));
  const setP = st.body.import.proposals.find(p => p.kind === 'set');
  const sr = await d.post(`/api/import/package-proposals/${setP.id}/accept`, { rowVersion: 1 }); assert.equal(sr.status, 200, JSON.stringify(sr.body));
  assert.equal((await d.post(`/api/element-sets/${sr.body.setId}/versions/1/submit`, {})).status, 200);
  for (const inf of [R.inf1, R.inf2]) { const a = await inf.post(`/api/element-sets/${sr.body.setId}/versions/1/approve`, { reason: 'Test approval' }); if (a.body.status === 'reviewed') break; }
  assert.equal((await admin.post(`/api/element-sets/${sr.body.setId}/versions/1/publish`, {})).status, 200);
  const pr = await d.post(`/api/import/package-proposals/${st.body.import.proposals.find(p => p.kind === 'pathway').id}/accept-pathway`, { rowVersion: 1 }); assert.equal(pr.status, 200, JSON.stringify(pr.body));
  assert.equal((await admin.post(`/api/pathways/${pr.body.pathwayId}/versions/1/publish`, {})).status, 200);
  const doc = JSON.parse(JSON.stringify(PACK)); doc.manifest.id = tag + '.rp'; doc.scope.pathways[0].id = tag + '.path';
  const rs = await d.post('/api/import/rule-packs', { format: 'ccis-package-bundle/1', artefacts: [{ manifest: man(tag + '.path', 'pathway', 'Stub') }, doc].map(art) });
  const ra = await d.post(`/api/import/rule-pack-proposals/${rs.body.import.proposals[0].id}/accept`, { rowVersion: 1 }); assert.equal(ra.status, 200, JSON.stringify(ra.body));
  const pin = await d.post(`/api/rule-packs/${ra.body.rulePackId}/pins`, { pathwayVersionId: pr.body.versionId }); assert.equal(pin.status, 200, JSON.stringify(pin.body));
  if (decision) assert.equal((await R.inf1.post(`/api/rule-pack-pins/${pin.body.pinId}/${decision}`, { reason: 'Reviewed.' })).status, 200);
  const p = await d.post('/api/patients', { name: 'Run Patient ' + tag, mrn: 'RR-' + seq, dob: '1980-01-01', sex: 'F' });
  const k = await d.post(`/api/patients/${p.body.patient.id}/cases`, { title: 'Run case' });
  const ap = await d.post(`/api/cases/${k.body.case.id}/applied-pathways`, { pathwayId: pr.body.pathwayId, version: 1 }); assert.equal(ap.status, 201, JSON.stringify(ap.body));
  return { caseId: k.body.case.id, packId: ra.body.rulePackId, d };
}
const runRules = x => x.d.post(`/api/cases/${x.caseId}/rule-run`, {});
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what) { for (let i = 0; i < 150; i++) { if (await fn()) return; await wait(30); } throw new Error('timed out: ' + what); }
async function openPage(user, caseId) {
  const jar = {}, fetched = [];
  const dom = await JSDOM.fromURL(env.base + '/', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      w.confirm = () => true;
      w.fetch = async (path, o = {}) => {
        fetched.push({ path: String(path), method: o.method || 'GET', body: o.body || '' });
        const res = await fetch(env.base + path, { ...o, headers: { ...(o.headers || {}), ...(jar.c ? { cookie: jar.c } : {}) } });
        const sc = res.headers.get('set-cookie'); if (sc) jar.c = sc.startsWith('sid=;') ? '' : sc.split(';')[0];
        return res;
      };
    } });
  const w = dom.window, d = w.document, ui = { w, d, fetched, $: id => d.getElementById(id), ev: s => w.eval(s), async close() { await wait(200); w.close(); } };
  await until(() => w.eval('typeof Srv') === 'object', 'page ready'); await wait(100);
  ui.$('lg_u').value = user; ui.$('lg_p').value = PW; await w.srvLogin(); await until(() => w.eval('Srv.user'), 'login');
  const pid = (await env.pool.query('SELECT patient_id FROM clinical_cases WHERE id = $1', [caseId])).rows[0].patient_id;
  await w.ptOpenCase(pid); await until(() => w.eval('!!CASE.serverId'), 'case open'); await until(() => ui.$('rulesList').innerHTML !== '', 'rules rendered');
  return ui;
}
const text = ui => ui.$('rulesList').textContent;

test('1. a doctor sees the panel with the banner and the empty state', async () => {
  const x = await fixture('approve'), ui = await openPage('doctor1', x.caseId);
  assert.notEqual(ui.$('rulesBox').style.display, 'none'); assert.match(ui.$('rulesBox').textContent, /Synthetic data, prototype\. Not for clinical use\./);
  assert.match(text(ui), /No rule prompt has been logged for this case\./); await ui.close();
});
test('2. Run shows a prompt with rule id, pack version, checksum prefix, records and the run counts', async () => {
  const x = await fixture('approve'), ui = await openPage('doctor1', x.caseId); await ui.w.rulesRun(); await until(() => /missingRule/.test(text(ui)), 'prompt');
  assert.match(text(ui), /pack v0\.1\.0/); assert.match(text(ui), /fingerprint [0-9a-f]{12}/); assert.match(text(ui), /Records read: /); assert.match(ui.$('rules_info').textContent, /Ran 1 set\(s\) of record checks; 1 prompt\(s\) found\./); await ui.close();
});
test('3. Dismiss with a reason shows who, when and the reason and removes the form', async () => {
  const x = await fixture('approve'), ui = await openPage('doctor1', x.caseId); await ui.w.rulesRun(); await until(() => ui.d.querySelector('[id^=rule_reason_]'), 'form');
  ui.d.querySelector('[id^=rule_reason_]').value = 'Known gap, reviewed.'; ui.d.querySelector('[data-act=rulesDismiss]').click();
  await until(() => /Dismissed by doctor1/.test(text(ui)), 'dismissed'); assert.match(text(ui), /Known gap, reviewed\./); assert.equal(ui.d.querySelector('[id^=rule_reason_]'), null); await ui.close();
});
test('4. an empty reason sends no request', async () => {
  const x = await fixture('approve'), ui = await openPage('doctor1', x.caseId); await ui.w.rulesRun(); await until(() => ui.d.querySelector('[id^=rule_reason_]'), 'form');
  const before = ui.fetched.length; ui.d.querySelector('[data-act=rulesDismiss]').click(); await wait(150);
  assert.equal(ui.fetched.slice(before).filter(f => /dismiss/.test(f.path)).length, 0); assert.match(ui.$('toast').textContent, /Write a reason first/); await ui.close();
});
test('5. a nurse does not see the panel', async () => {
  const x = await fixture('approve'), jar = {}; const dom = await JSDOM.fromURL(env.base + '/', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { w.fetch = async (p, o = {}) => { const res = await fetch(env.base + p, { ...o, headers: { ...(o.headers || {}), ...(jar.c ? { cookie: jar.c } : {}) } }); const sc = res.headers.get('set-cookie'); if (sc) jar.c = sc.startsWith('sid=;') ? '' : sc.split(';')[0]; return res; }; } });
  const w = dom.window; await until(() => w.eval('typeof Srv') === 'object', 'ready'); await wait(100);
  w.document.getElementById('lg_u').value = 'nurse1'; w.document.getElementById('lg_p').value = PW; await w.srvLogin(); await until(() => w.eval('Srv.user'), 'login');
  const pid = (await env.pool.query('SELECT patient_id FROM clinical_cases WHERE id = $1', [x.caseId])).rows[0].patient_id; await w.ptOpenCase(pid); await until(() => w.eval('!!CASE.serverId'), 'open'); await wait(200);
  assert.equal(w.document.getElementById('rulesBox').style.display, 'none'); w.close();
});
test('6. an archived case shows no Run button and no dismiss form', async () => {
  const x = await fixture('approve'); await runRules(x);
  const ui = await openPage('doctor1', x.caseId); assert.ok(ui.d.querySelector('[id^=rule_reason_]'));
  ui.w.eval("CASE.status='archived'"); ui.w.renderRules(); assert.equal(ui.d.querySelector('[id^=rule_reason_]'), null); assert.equal(ui.$('rules_run').style.display, 'none'); await ui.close();
});
test('7. hostile text in a reason and a rule id renders as text, not markup', async () => {
  const x = await fixture('approve'); await runRules(x); const id = (await env.pool.query('SELECT id FROM rule_fires WHERE case_id = $1 ORDER BY id LIMIT 1', [x.caseId])).rows[0].id;
  await env.pool.query("INSERT INTO rule_dismissals(rule_fire_id, reason, dismissed_by) VALUES ($1, $2, (SELECT id FROM users WHERE username = 'doctor1'))", [id, '<img src=x onerror=window.PWNED=1>']);
  await env.pool.query("INSERT INTO rule_fires(case_id, rule_pack_id, rule_id, pack_version, pack_checksum, record_refs, run_sha256, fired_by) VALUES ($1,$2,$3,'1',$4,'[]',repeat('c',64),(SELECT id FROM users WHERE username = 'doctor1'))", [x.caseId, x.packId, '<b id=boom>rule</b>', 'sha256:' + 'd'.repeat(64)]);
  const ui = await openPage('doctor1', x.caseId); assert.equal(ui.d.querySelector('#rulesList img'), null); assert.equal(ui.d.getElementById('boom'), null); assert.equal(ui.ev('window.PWNED'), undefined);
  assert.match(text(ui), /<img src=x onerror=window\.PWNED=1>/); assert.match(text(ui), /<b id=boom>rule<\/b>/); await ui.close();
});
test('8. a second Run adds a new, undismissed prompt', async () => {
  const x = await fixture('approve'), ui = await openPage('doctor1', x.caseId); await ui.w.rulesRun(); await until(() => ui.d.querySelector('[id^=rule_reason_]'), 'form');
  ui.d.querySelector('[id^=rule_reason_]').value = 'First.'; ui.d.querySelector('[data-act=rulesDismiss]').click(); await until(() => /Dismissed by/.test(text(ui)), 'dismissed');
  await ui.w.rulesRun(); await until(() => ui.d.querySelectorAll('#rulesList .cd').length === 2, 'two prompts'); assert.equal(ui.d.querySelectorAll('[id^=rule_reason_]').length, 1); await ui.close();
});
