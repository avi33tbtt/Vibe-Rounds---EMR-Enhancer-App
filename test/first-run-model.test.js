'use strict';
// Row U3.3c1: modules/98-first-run.js, the pure model. No database, no page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'modules', '98-first-run.js'), 'utf8');
const M = vm.runInNewContext(src + '\nEMR_FIRST_RUN', {});
const model = (o) => JSON.parse(JSON.stringify(M.model(o)));
const S = { server: true, signedIn: true, canWriteCases: true, screen: 'cases' };

test('local mode: New case', () => {
  const m = model({ screen: 'cases' });
  assert.equal(m.show, true);
  assert.deepEqual(m.primary, { label: 'New case', act: 'newCase' });
  assert.equal(model({ screen: 'patients' }).show, false);
});

test('server, signed out: sign in (goPatients)', () => {
  const m = model({ server: true, screen: 'case' });
  assert.deepEqual(m.primary, { label: 'Sign in to open a case', act: 'goPatients' });
});

test('server, signed in: Open a case from Patients; without cases:write no button', () => {
  assert.deepEqual(model(S).primary, { label: 'Open a case from Patients', act: 'goPatients' });
  const m = model({ ...S, canWriteCases: false });
  assert.equal(m.primary, null);
  assert.equal(m.sentence, 'Your role cannot open cases.');
});

test('patients screen: register action only with the permission', () => {
  assert.equal(model({ ...S, screen: 'patients' }).primary.act, 'ptToggleForm');
  assert.equal(model({ ...S, screen: 'patients', canWriteCases: false }).primary, null);
});

test('the sample note appears only with canLoadSample, only signed in, and is never a button', () => {
  assert.equal(model(S).note, null);
  const m = model({ ...S, canLoadSample: true });
  assert.match(m.note, /Load the sample \(synthetic\)/);
  assert.equal(m.primary.act, 'goPatients');
  assert.equal(model({ server: true, canLoadSample: true, screen: 'cases' }).note, null);
});

test('non-true and hostile values count as false; an unknown screen shows nothing', () => {
  const h = '<img src=x onerror=alert(1)>';
  const m = model({ server: 'true', signedIn: h, canWriteCases: 1, canLoadSample: h, screen: 'cases' });
  assert.match(m.sentence, /^No case is open/);
  assert.ok(!JSON.stringify(m).includes('<img'));
  assert.equal(model({ ...S, screen: h }).show, false);
  assert.equal(model().show, false);
});

test('the module source has no request, storage, markup, clock or randomness', () => {
  const code = src.split('\n').filter((l) => !l.startsWith('//')).join('\n');
  for (const re of [/fetch\(/, /localStorage|sessionStorage|indexedDB/, /innerHTML/, /Date\b/, /Math\.random/, /document\.|window\./]) assert.ok(!re.test(code), String(re));
});
