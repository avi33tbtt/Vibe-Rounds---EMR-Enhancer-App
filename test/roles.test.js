'use strict';
// Row U3.6c1: the plain role names. No database, no page.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { PERMS } = require('../permissions');

const src = fs.readFileSync(path.join(__dirname, '..', 'modules', '99-roles.js'), 'utf8');
const R = vm.runInContext(src + ';EMR_ROLES', vm.createContext({}));

test('the five names', () => {
  assert.equal(R.label('admin'), 'Administrator');
  assert.equal(R.label('doctor'), 'Doctor');
  assert.equal(R.label('nurse'), 'Nurse');
  assert.equal(R.label('viewer'), 'Viewer');
  assert.equal(R.label('informatician'), 'Clinical informatics reviewer');
});

test('an unknown role is returned as stored, cut at 40 characters', () => {
  assert.equal(R.label('auditor'), 'auditor');
  assert.equal(R.label('x'.repeat(60)).length, 40);
  assert.equal(R.label(null), '');
  assert.equal(R.label(7), '');
});

test('a hostile or prototype-key role stays plain text', () => {
  assert.equal(R.label('<img src=x onerror=1>'), '<img src=x onerror=1>');
  assert.equal(R.label('__proto__'), '__proto__');
  assert.equal(R.label('constructor'), 'constructor');
  assert.equal(R.label('toString'), 'toString');
});

test('every role in permissions.js has a name, and every name is a role', () => {
  const roles = [...new Set(Object.values(PERMS).flat())].sort();
  assert.deepEqual(Object.keys(R.NAMES).sort(), roles);
});

test('the module reads no network, storage or markup', () => {
  for (const w of ['fetch', 'localStorage', 'sessionStorage', 'innerHTML', 'XMLHttpRequest', 'Date.now', 'Math.random']) {
    assert.ok(!src.includes(w), w);
  }
});
