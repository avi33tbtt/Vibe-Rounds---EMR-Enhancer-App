// GLOSSARY (plan row U2.3a): one data file of terms, their plain names and meanings, and a lookup. Prototype. Synthetic data only. Not for clinical use.
// Pure: no DOM, clock, storage or network, no imports. The data is `glossary.json` (Studio holds the master; CCIS and EMR keep byte copies, rows U2.3b and U2.3c).
// Display only: a plain name never replaces an id, a file name or a fingerprint. Wording is `draft-unreviewed` until U2.2 and U2.6.
// Text from a file is untrusted: control characters become spaces, long text is cut; views must use textContent only (hostile test in test/glossary.test.js).

export const FORMAT = 'vibe-rounds-glossary/1';
export const MAX_TEXT = 240;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export function cleanText(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}...` : s;
}

// How a typed or displayed name is compared: case, hyphens and runs of spaces do not matter.
export const normalise = (v) => (typeof v === 'string' ? v.toLowerCase().replace(/[-\s]+/g, ' ').trim() : '');

// Checks the file shape and returns a frozen glossary { status, entries }, or { errors }. Nothing is repaired silently.
export function parseGlossary(raw) {
  const errors = [];
  if (!isObj(raw) || raw.format !== FORMAT) return { errors: [`format must be ${FORMAT}`] };
  if (!Array.isArray(raw.entries) || raw.entries.length === 0) return { errors: ['entries must be a non-empty list'] };
  const entries = [];
  const terms = new Set();
  const names = new Map();
  for (const [i, r] of raw.entries.entries()) {
    const at = `entries[${i}]`;
    if (!isObj(r)) { errors.push(`${at} must be an object`); continue; }
    const text = (k) => { const s = cleanText(r[k]); if (s === '') errors.push(`${at}.${k} must be non-empty text`); return s; };
    const list = (k) => { if (!Array.isArray(r[k]) || r[k].some((x) => cleanText(x) === '')) { errors.push(`${at}.${k} must be a list of text`); return []; } return r[k].map(cleanText); };
    const e = { term: text('term'), aliases: list('aliases'), plain: text('plain'), meaning: text('meaning'), example: text('example'), seeAlso: list('seeAlso'), keepInAdvanced: r.keepInAdvanced === true };
    if (typeof r.keepInAdvanced !== 'boolean') errors.push(`${at}.keepInAdvanced must be true or false`);
    if (terms.has(e.term)) errors.push(`${at}: term "${e.term}" appears twice`);
    terms.add(e.term);
    for (const n of new Set([e.term, ...e.aliases, e.plain].map(normalise))) {
      if (names.has(n) && names.get(n) !== e.term) errors.push(`${at}: the name "${n}" belongs to both "${names.get(n)}" and "${e.term}"`);
      names.set(n, e.term);
    }
    entries.push(Object.freeze(e));
  }
  for (const e of entries) for (const s of e.seeAlso) if (!terms.has(s)) errors.push(`"${e.term}" sees also "${s}", which is not a term`);
  return errors.length ? { errors } : { status: cleanText(raw.status), entries: Object.freeze(entries) };
}

// The entry for a term, an alias or a plain name; undefined when there is none (nothing is guessed).
export function lookup(glossary, name) {
  const key = normalise(name);
  if (key === '' || !glossary || !Array.isArray(glossary.entries)) return undefined;
  return glossary.entries.find((e) => [e.term, ...e.aliases, e.plain].some((n) => normalise(n) === key));
}

// What a "?" popover shows, as plain strings. See-also entries are shown by their plain name.
export function describe(glossary, name) {
  const e = lookup(glossary, name);
  if (!e) return undefined;
  const plainOf = (t) => lookup(glossary, t)?.plain ?? t;
  return { title: e.plain, term: e.term, meaning: e.meaning, example: e.example, seeAlso: e.seeAlso.map(plainOf), keepInAdvanced: e.keepInAdvanced };
}
