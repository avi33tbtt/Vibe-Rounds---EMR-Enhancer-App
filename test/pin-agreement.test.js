'use strict';
// Task U1.8: the two CCIS pins in this repo agree, and CI checks the copies against CCIS at that commit.
// Pure: no database, no server, no network. Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const json = rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const contracts = json('contracts/SOURCE.json');
const vendor = json('vendor/ccis/SOURCE.json');
const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');

test('1. contracts/SOURCE.json and vendor/ccis/SOURCE.json name the same CCIS commit', () => {
  assert.match(contracts.commit, /^[0-9a-f]{40}$/);
  assert.equal(vendor.commit, contracts.commit, 'move both pins together (schemas and code)');
});

test('2. the two pins name the same standard version', () => {
  assert.equal(vendor.standard, contracts.standard);
});

test('3. CI reads the commit from contracts/SOURCE.json instead of typing one', () => {
  assert.match(ci, /contracts\/SOURCE\.json/);
  assert.doesNotMatch(ci, /\b[0-9a-f]{40}\b/, 'a hard-coded commit in ci.yml would drift from the pin');
});

test('4. CI checks CCIS out at that commit and runs the byte-for-byte cases with CCIS_DIR set', () => {
  assert.match(ci, /repository:\s*avi33tbtt\/Vibe-Rounds---CCIS/);
  assert.match(ci, /ref:\s*\$\{\{\s*steps\.ccis_pin\.outputs\.sha\s*\}\}/);
  assert.match(ci, /CCIS_DIR:\s*_ccis/);
  assert.match(ci, /test\/contracts-pin\.test\.js/);
  assert.match(ci, /test\/vendor-ccis\.test\.js/);
});
