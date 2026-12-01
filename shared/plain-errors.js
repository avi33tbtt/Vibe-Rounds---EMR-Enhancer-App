// PLAIN-LANGUAGE ERRORS (plan row U2.5a): one data file that says, for each refusal code, what happened, why it matters and what to do next. Prototype. Synthetic data only. Not for clinical use.
// Pure: no DOM, clock, storage or network, no imports. The data is `plain-errors.json`. Studio holds the master; the other apps copy it in later rows.
// Display only: the code stays the code and is shown in a collapsed "details" line. Wording is `draft-unreviewed` until U2.2 and U2.6.
// Text from a file is untrusted: control characters become spaces, long text is cut; views must use textContent only (hostile test in test/plain-errors.test.js).

export const FORMAT = 'vibe-rounds-plain-errors/1';
export const MAX_TEXT = 240;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export function cleanText(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}...` : s;
}

// Checks the file shape and returns a frozen { status, entries }, or { errors }. Nothing is repaired silently.
export function parsePlainErrors(raw) {
  if (!isObj(raw) || raw.format !== FORMAT) return { errors: [`format must be ${FORMAT}`] };
  if (!Array.isArray(raw.entries) || raw.entries.length === 0) return { errors: ['entries must be a non-empty list'] };
  const errors = [];
  const seen = new Set();
  const entries = [];
  for (const [i, r] of raw.entries.entries()) {
    const at = `entries[${i}]`;
    if (!isObj(r)) { errors.push(`${at} must be an object`); continue; }
    const text = (k) => { const s = cleanText(r[k]); if (s === '') errors.push(`${at}.${k} must be non-empty text`); return s; };
    const e = { code: typeof r.code === 'string' ? r.code.trim() : '', what: text('what'), why: text('why'), next: text('next') };
    if (e.code === '' || e.code !== r.code) errors.push(`${at}.code must be non-empty text with no spaces around it`);
    if (seen.has(e.code)) errors.push(`${at}: code "${e.code}" appears twice`);
    seen.add(e.code);
    entries.push(Object.freeze(e));
  }
  return errors.length ? { errors } : { status: cleanText(raw.status), entries: Object.freeze(entries) };
}

// The entry for a code; undefined when there is none (nothing is guessed, and prototype keys such as __proto__ find nothing).
export function lookup(errors, code) {
  if (typeof code !== 'string' || !errors || !Array.isArray(errors.entries)) return undefined;
  return errors.entries.find((e) => e.code === code);
}

// What an error message shows. A known code gives three parts and a collapsed details line; an unknown code is still shown, as stored, with a general sentence.
export const UNKNOWN = Object.freeze({
  what: 'Something stopped this step.',
  why: 'The program did not give a reason it can explain in plain words.',
  next: 'Nothing was changed. Try again, and if it happens again keep the details below for the person who looks after the program.',
});
export function describe(errors, code) {
  const e = lookup(errors, code);
  const shown = typeof code === 'string' ? cleanText(code) : '';
  if (!e) return { known: false, what: UNKNOWN.what, why: UNKNOWN.why, next: UNKNOWN.next, details: shown === '' ? 'No code was given.' : `Code: ${shown}` };
  return { known: true, what: e.what, why: e.why, next: e.next, details: `Code: ${e.code}` };
}
