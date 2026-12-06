'use strict';
// Fixed clinical code catalogue (shared/clinical-elements.json): drugs (RxNorm), tests (LOINC), allergens (SNOMED CT).
// READ ONLY: nothing in the app adds, edits or removes an entry; the file changes only in a reviewed commit.
// A standard Coding leaves the server (FHIR export, CCIS envelope) only when the server's code mode is "standard" AND the entry is `confirmed`
// (or CODE_ALLOW_UNCONFIRMED=1, for testing). Local codes (vr.*) are never exported as a FHIR Coding.
const fs = require('fs');
const path = require('path');

const SYSTEMS = { drug: 'http://www.nlm.nih.gov/research/umls/rxnorm', test: 'http://loinc.org', allergen: 'http://snomed.info/sct' };
const KINDS = Object.keys(SYSTEMS);
const KEY_RE = /^[a-z][a-z0-9_]{1,47}$/;
const USER_CODE_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const USER_PREFIX = 'vr.user.';

function validate(doc) {
  if (!doc || !Array.isArray(doc.elements)) throw new Error('clinical-elements.json: "elements" must be a list');
  const keys = new Set(), locals = new Set();
  for (const e of doc.elements) {
    if (!e || !KINDS.includes(e.kind)) throw new Error('clinical-elements.json: unknown kind on ' + JSON.stringify(e && e.key));
    if (!KEY_RE.test(e.key || '')) throw new Error('clinical-elements.json: bad key ' + JSON.stringify(e.key));
    const id = e.kind + ':' + e.key;
    if (keys.has(id)) throw new Error('clinical-elements.json: duplicate ' + id);
    keys.add(id);
    if (!e.local || e.local.code !== 'vr.' + e.kind + '.' + e.key || typeof e.local.display !== 'string' || !e.local.display.trim()) throw new Error('clinical-elements.json: bad local code on ' + id);
    if (locals.has(e.local.code)) throw new Error('clinical-elements.json: duplicate local code ' + e.local.code);
    locals.add(e.local.code);
    const s = e.standard;
    if (!s || s.system !== SYSTEMS[e.kind] || !/^\S+$/.test(s.code || '') || typeof s.display !== 'string' || !s.display.trim()) throw new Error('clinical-elements.json: bad standard code on ' + id);
    if (typeof e.confirmed !== 'boolean') throw new Error('clinical-elements.json: "confirmed" must be true or false on ' + id);
  }
  return doc.elements;
}
const ELEMENTS = Object.freeze(validate(JSON.parse(fs.readFileSync(path.join(__dirname, 'shared', 'clinical-elements.json'), 'utf8'))).map(e => Object.freeze(e)));

const list = kind => ELEMENTS.filter(e => !kind || e.kind === kind);
const get = (key, kind) => ELEMENTS.find(e => e.key === key && (!kind || e.kind === kind)) || null;
const allowUnconfirmed = (env = process.env) => env.CODE_ALLOW_UNCONFIRMED === '1';
const usable = (e, opts = {}) => !!e && (e.confirmed === true || opts.allowUnconfirmed === true);

// The standard Coding for an entry, or null (not confirmed). Only system, code and display leave the server.
function standardCoding(e, opts = {}) {
  return usable(e, opts) ? { system: e.standard.system, code: e.standard.code, display: e.standard.display } : null;
}
// verify(row) callback for the FHIR mappers. Local mode: always null, so the export stays text.
function verifyFor(kind, mode, opts = {}) {
  return row => (mode === 'standard' && row && row.element_key ? standardCoding(get(row.element_key, kind), opts) : null);
}
// The code a screen shows beside a name, in the active mode. { label, pending } or null when the row has no code at all.
function shownCode(row, kind, mode, opts = {}) {
  const e = row && row.element_key ? get(row.element_key, kind) : null;
  if (e) {
    if (mode === 'local') return { label: e.local.code, system: 'local' };
    const c = standardCoding(e, opts);
    return c ? { label: c.code, system: c.system } : { label: e.local.code, system: 'local', pending: true };
  }
  if (row && row.local_code) return { label: row.local_code, system: 'local' };
  return null;
}
// A user-assigned local code for a free-text entry. Always lives under "vr.user." so it can never look like a catalogue or standard code.
function normalizeUserCode(raw) {
  if (typeof raw !== 'string') return { error: 'The local code must be text.' };
  let v = raw.trim().toLowerCase();
  if (v.startsWith(USER_PREFIX)) v = v.slice(USER_PREFIX.length);
  if (!USER_CODE_RE.test(v)) return { error: 'The local code must be 1 to 48 characters: letters, digits, dot, dash or underscore, starting with a letter or digit.' };
  return { value: USER_PREFIX + v };
}
// What the browser may see: no way to change anything, and the standard code only when it is usable.
function publicView(mode, opts = {}) {
  return ELEMENTS.map(e => ({ key: e.key, kind: e.kind, display: e.local.display, localCode: e.local.code, confirmed: e.confirmed,
    standard: standardCoding(e, opts) }));
}
module.exports = { SYSTEMS, KINDS, USER_PREFIX, list, get, allowUnconfirmed, usable, standardCoding, verifyFor, shownCode, normalizeUserCode, publicView, validate };
