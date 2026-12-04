'use strict';
// Task D24: acceptance of the package-pathway flow in a real browser (Chrome via playwright-core), real server and PostgreSQL.
//   import, review, publish, apply two pathways -> composed form (shared concept once) -> values -> Longitudinal concept trend -> rule prompt, dismiss, run again -> native path only.
// Fixtures are small synthetic DM-like and CKD-like stand-ins (ED-129); acceptance with the real CCIS content is E14 and G1. Needs Chrome (CHROME_PATH) and TEST_DATABASE_URL.
// Without a browser the test is skipped, and FAILS when CI=true or SAFETY_REQUIRE_BROWSER=1. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setup, client, reviewers, PW } = require('./helpers');

const MUST_RUN = process.env.CI === 'true' || process.env.SAFETY_REQUIRE_BROWSER === '1';
let chromium; try { ({ chromium } = require('playwright-core')); } catch (_) { /* reported below */ }
let env, C, R, browser, launchError;
test.before(async () => {
  env = await setup({ contextSecret: 'test-secret-test-secret-test-secret-1234', contextNow: () => new Date() }); R = await reviewers(env.base);
  C = await import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'ccis', 'ccis-compile.js')).href);
  try {
    if (!chromium) throw new Error('playwright-core is not installed (run npm install)');
    const args = ['--no-sandbox', '--disable-dev-shm-usage'];
    browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: true, args } : { channel: 'chrome', headless: true, args });
  } catch (e) { launchError = e; }
});
test.after(async () => { if (browser) await browser.close(); await env.close(); });

const as = async u => { const c = client(env.base); assert.equal((await c.login(u)).status, 200); return c; };
const art = doc => ({ checksum: C.checksumOf(C.canonicalize(doc).text), document: doc });
const man = (id, type, name) => ({ id, name, type, version: '0.1.0', status: 'draft', publisher: { name: 'Synthetic test publisher' }, standard: { version: '0.2.0' } });
const loc = code => ({ codeSystem: { id: 'local', version: '0.1.0' }, code, mapping: { status: 'mapped' } });
const TERMS = { manifest: man('t.terms', 'terminology-package', 'Terms'), codeSystem: { id: 'local', version: '0.1.0' }, concepts: [{ key: 'pulse-rate', display: 'Pulse rate' }, { key: 'note-text', display: 'Note' }, { key: 'temp', display: 'Temperature' }, { key: 'dm-extra', display: 'DM extra' }, { key: 'ckd-extra', display: 'CKD extra' }] };
const el = (id, name, concept, fid, extra) => ({ manifest: man(id, 'contextual-element', name), intent: { purpose: 'Record information.' }, provenance: { origin: 'x', basis: 'Synthetic basis.' },
  fields: [{ key: 'f', label: 'Field ' + name, type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc(concept), 'x-emrFieldId': fid }, ...(extra ? [{ key: 'g', label: 'Extra ' + name, type: 'quantity', units: ['/min'], cardinality: { min: 0, max: 1 }, concept: loc(extra), 'x-emrFieldId': fid + 'x' }] : [])] });
const pw = (id, name, ...ids) => ({ manifest: man(id, 'pathway', name), scope: 'Scope.', elements: ids.map(i => ({ id: i, type: 'contextual-element', range: '0.1.0' })), stages: [],
  entryForm: { sections: [{ id: 'main', label: 'Main', items: ids.map(i => ({ kind: 'element', element: i })) }] }, contexts: [{ id: 'ctx', label: 'Context', elements: ids }] });
// a synthetic data-quality pack on the CKD-like pathway: "no temperature record" fires, because no temperature is ever entered here
const PACK = { manifest: man('t.dq-pack', 'rule-pack', 'Synthetic data-quality pack'), class: 'data-quality', scope: { pathways: [{ id: 'ckd.path', type: 'pathway', version: '0.1.0' }] },
  inputs: [{ id: 'recA', concept: 'temp', read: 'latest' }], parameters: [],
  rules: [{ id: 'missingRule', kind: 'missing', severity: 'info', message: { template: 'No {concept} record was found.' }, when: { op: 'not', args: [{ op: 'is-present', args: [{ ref: 'input', id: 'recA' }] }] } }],
  tests: [{ id: 'mfires', rule: 'missingRule', fixture: 'm-fires', synthetic: true, enables: [], expect: 'fires' }, { id: 'mquiet', rule: 'missingRule', fixture: 'm-quiet', synthetic: true, enables: [], expect: 'does-not-fire' }, { id: 'mna', rule: 'missingRule', fixture: 'm-na', synthetic: true, enables: [], expect: 'not-evaluated' }],
  provenance: { origin: 'Synthetic', basis: 'Synthetic basis for tests.' }, sourceNote: 'Synthetic demo content.' };

async function publishSet(d, setId) {
  assert.equal((await d.post(`/api/element-sets/${setId}/versions/1/submit`, {})).status, 200);
  for (const inf of [R.inf1, R.inf2]) { const a = await inf.post(`/api/element-sets/${setId}/versions/1/approve`, { reason: 'Test approval' }); if (a.body.status === 'reviewed') break; }
  assert.equal((await (await as('admin1')).post(`/api/element-sets/${setId}/versions/1/publish`, {})).status, 200);
}
async function pkgPathway(tag, concepts) {   // stage, accept sets, review, publish; accept and publish the pathway
  const d = await as('doctor1'), els = concepts.map((c, i) => el(`${tag}.e${i}`, `${tag}E${i}`, c, `${tag}_f${i}`, i === 0 ? tag + '-extra' : null));
  const r = await d.post('/api/import/packages', { format: 'ccis-package-bundle/1', artefacts: [TERMS, ...els, pw(tag + '.path', tag + ' Path', ...els.map(e => e.manifest.id))].map(art) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  for (const p of r.body.import.proposals.filter(x => x.kind === 'set')) { const a = await d.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: 1 }); assert.equal(a.status, 200, JSON.stringify(a.body)); await publishSet(d, a.body.setId); }
  const a = await d.post(`/api/import/package-proposals/${r.body.import.proposals.find(x => x.kind === 'pathway').id}/accept-pathway`, { rowVersion: 1 }); assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal((await (await as('admin1')).post(`/api/pathways/${a.body.pathwayId}/versions/1/publish`, {})).status, 200);
  return { pathwayId: a.body.pathwayId, versionId: a.body.versionId };
}
const ago = days => new Date(Date.now() - days * 86400000).toISOString();

test('browser acceptance: two pathways, composed form, concept trend, rule prompt and dismissal, native path only', async t => {
  if (!browser) { if (MUST_RUN) assert.fail('No browser available but one is required here: ' + (launchError && launchError.message)); return t.skip('no Chrome found (' + (launchError && launchError.message.split('\n')[0]) + ')'); }
  const d = await as('doctor1'), dm = await pkgPathway('dm', ['pulse-rate', 'note-text']), ckd = await pkgPathway('ckd', ['pulse-rate', 'temp']);
  const rs = await d.post('/api/import/rule-packs', { format: 'ccis-package-bundle/1', artefacts: [{ manifest: man('ckd.path', 'pathway', 'Stub') }, PACK].map(art) });
  const ra = await d.post(`/api/import/rule-pack-proposals/${rs.body.import.proposals[0].id}/accept`, { rowVersion: 1 }); assert.equal(ra.status, 200, JSON.stringify(ra.body));
  const pin = await d.post(`/api/rule-packs/${ra.body.rulePackId}/pins`, { pathwayVersionId: ckd.versionId }); assert.equal(pin.status, 200, JSON.stringify(pin.body));
  assert.equal((await R.inf1.post(`/api/rule-pack-pins/${pin.body.pinId}/approve`, { reason: 'Reviewed.' })).status, 200);
  // a patient with a hostile name, a case with both pathways applied, three entries of one shared concept: 72 and 80 on two days, then an explicit unknown
  const HOSTILE = '<img src=x onerror=window.PWNED=1>';
  const p = await d.post('/api/patients', { name: HOSTILE, mrn: 'PRB-1', dob: '1960-01-01', sex: 'F' }); assert.equal(p.status, 201, JSON.stringify(p.body));
  const k = (await d.post(`/api/patients/${p.body.patient.id}/cases`, { title: 'Acceptance case' })).body.case.id, pins = {};
  for (const x of [dm, ckd]) { const r = await d.post(`/api/cases/${k}/applied-pathways`, { pathwayId: x.pathwayId, version: 1 }); assert.equal(r.status, 201, JSON.stringify(r.body)); for (const s of r.body.appliedSets) pins[s.slug] = s.id; }
  const obs = async (slug, field, o) => { const r = await d.post(`/api/cases/${k}/observations`, { observations: [{ appliedSetId: pins[slug], fieldKey: field, sourceType: 'clinician', ...o }] }); assert.equal(r.status, 201, JSON.stringify(r.body)); };
  assert.equal(Object.keys(pins).length, 4, JSON.stringify(pins));
  await obs('dm-e0', 'dm_f0', { value: 72, unit: '/min', effectiveAt: ago(30) });
  await obs('ckd-e0', 'ckd_f0', { value: 80, unit: '/min', effectiveAt: ago(10) });
  await obs('dm-e0', 'dm_f0', { unknown: true, effectiveAt: ago(5) });

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } }), page = await ctx.newPage(), problems = [], fetched = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  page.on('request', r => { if (['fetch', 'xhr'].includes(r.resourceType())) fetched.push(new URL(r.url()).pathname); });
  page.setDefaultTimeout(10000);
  await page.goto(env.base + '/'); await page.locator('[data-t=patients]').click();
  await page.fill('#lg_u', 'doctor1'); await page.fill('#lg_p', PW); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('#who', { hasText: 'doctor1 (Doctor)' }).waitFor();
  const row = page.locator('#ptList .item', { hasText: 'PRB-1' }); await row.waitFor();
  await row.getByRole('button', { name: 'Open case' }).first().click(); await page.locator('#pbanner', { hasText: 'PRB-1' }).waitFor();

  // composed form: both pathways, the shared concept drawn once, its other user named
  await page.locator('nav [data-t=case]').click();
  const forms = page.locator('#forms'); await forms.getByText('Also used by').first().waitFor();
  assert.equal(await forms.getByText('Also used by').count(), 1, 'one shared concept, one owner line');
  assert.equal(await forms.locator('[data-act=setVal][data-arg=dm_f0], [data-act=setVal][data-arg=ckd_f0]').count(), 1, 'the shared field is drawn once');
  assert.equal(await forms.locator('[data-act=setVal][data-arg=dm_f0x], [data-act=setVal][data-arg=ckd_f0x]').count(), 2, 'each pathway keeps its own extra field');
  assert.equal(await forms.locator('[data-act=setVal][data-arg=dm_f1]').count(), 1); assert.equal(await forms.locator('[data-act=setVal][data-arg=ckd_f1]').count(), 1);

  // Longitudinal: the concept series offers both fields, plots the two numbers and never the unknown as zero
  await page.locator('#navLongitudinal').click();
  const box = page.locator('#longitudinalBox'); await box.locator('#lg_trend').waitFor();
  await page.selectOption('#lg_trend', await box.locator('#lg_trend option', { hasText: 'pulse-rate' }).getAttribute('value'));
  await page.locator('#lg_chart').waitFor();
  assert.equal(await page.locator('#lg_chart circle').count(), 2, 'two numbers plotted, the unknown is not');
  const note = await box.innerText(); assert.match(note, /From: .*dm-e0\/dm_f0/); assert.match(note, /ckd-e0\/ckd_f0/);
  assert.match(await page.locator('#lg_chart').textContent(), /80/); assert.doesNotMatch(await page.locator('#lg_chart').textContent(), /(^|\s)0(\s|$)/);

  // rules panel: run, prompt with rule id, pack version, records read; dismiss with a hostile reason; run again, a new undismissed prompt
  await page.locator('nav [data-t=case]').click();
  const list = page.locator('#rulesList'); await page.locator('#rules_run').click(); await list.getByText('missingRule').first().waitFor();
  const first = await list.innerText(); assert.match(first, /pack v0\.1\.0/); assert.match(first, /fingerprint [0-9a-f]{12}/); assert.match(first, /Records read: /);
  await list.locator('[id^=rule_reason_]').fill('<b id=boom>reviewed</b>'); await list.locator('[data-act=rulesDismiss]').click();
  await list.getByText('Dismissed by doctor1').waitFor();
  assert.equal(await page.locator('#boom').count(), 0, 'the reason is text, not markup');
  await page.locator('#rules_run').click(); await page.waitForFunction(() => document.querySelectorAll('#rulesList .cd').length === 2);
  assert.equal(await list.locator('[id^=rule_reason_]').count(), 1, 'only the new prompt can be dismissed');

  // hostile strings stay text; the whole run stayed on the native path
  assert.equal(await page.locator('#pbanner img').count(), 0); assert.equal(await page.evaluate(() => window.PWNED), undefined);
  assert.ok(fetched.length > 5, 'the page made API calls: ' + fetched.length);
  assert.deepEqual(fetched.filter(u => /fhir|questionnaire|bundle/i.test(u) && !/^\/api\/import\//.test(u)), [], 'no FHIR path (ED-20)');
  assert.deepEqual(problems, [], 'no script errors in the browser');
  await ctx.close();
});
