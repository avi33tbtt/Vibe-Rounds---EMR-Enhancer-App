'use strict';
// Row U4.15: the demo script and the tutorials tell one story. Reads docs and the tour data only. No database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const script = read('docs/DEMO-SCRIPT.md');
const runbook = read('docs/DEMO-RUNBOOK.md');
const tours = read('modules/96-tours.js');

test('1. the script keeps the synthetic banner line and steps 1 to 7 in order', () => {
  assert.match(script, /^# Demo script/);
  assert.match(script, /Synthetic data only\. Prototype\. Not for clinical use\./);
  const nums = [...script.matchAll(/^(\d)\. \*\*/gm)].map((m) => Number(m[1]));
  assert.deepEqual(nums, [1, 2, 3, 4, 5, 6, 7]);
});

test('2. every EMR tour id the script names exists in the tour data', () => {
  const named = new Set([...script.matchAll(/`(clinician-case|reviewer-package)`/g)].map((m) => m[1]));
  assert.ok(named.has('clinician-case') && named.has('reviewer-package'));
  for (const id of named) assert.ok(tours.includes(`id:'${id}'`), `tour ${id} is not in modules/96-tours.js`);
});

test('3. the tutorial step names the script quotes are in the clinician tour', () => {
  for (const id of ['patients', 'case', 'pathway', 'values', 'snapshot', 'before', 'statuses', 'import', 'acknowledge']) {
    assert.ok(tours.includes(`id:'${id}'`), `step ${id} is missing from the tour`);
  }
});

test('4. the story is DM/CKD, the data matches the acceptance case, and no advice words appear', () => {
  assert.match(script, /DM\/CKD/);
  assert.match(script, /eight values/);
  assert.match(script, /15 results/);
  assert.match(script, /Cannot be given/);
  assert.match(script, /test-only placeholders/);
  const withoutNegation = script.replace('never a treatment recommendation', '');   // the one allowed use: saying what the demo does not do
  assert.doesNotMatch(withoutNegation, /\b(dose|dosing|recommend\w*|should give|should start|should stop)\b/i);
});

test('5. the runbook points at the DM/CKD story and still has its snake click path', () => {
  assert.match(runbook, /Which story/);
  assert.match(runbook, /e2e\.js --pathway dm-ckd/);
  assert.match(runbook, /demo:run/);
});

test('6. the script shows the acknowledge limit honestly and keeps the snake variant', () => {
  assert.match(script, /already did this as `doctor1`/);
  assert.match(script, /## Snake variant/);
});
