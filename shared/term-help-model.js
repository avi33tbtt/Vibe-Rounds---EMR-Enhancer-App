// Term help model (plan row U4.8a): what a small "?" popover shows, and which headings get one. Prototype. Synthetic data only. Not for clinical use.
// MASTER FILE: it lives in the Studio repo (src/term-help-model.js). CCIS and the EMR take byte copies (U4.8b, U4.8c); do not edit a copy.
// Pure: no imports, no clock, no storage, no network. The glossary lookup result (`describe`, from glossary.js) is handed in.
// Wording is `draft-unreviewed` (U2.2, U2.6). Display only: a plain name never replaces an id, a file name or a fingerprint.

const SELECTOR = /^[A-Za-z0-9#._\-[\]=" >:]{1,120}$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) : '');

// items: [{ selector, term, contains? }] (contains: the heading text must include it, case ignored) -> { ok: true } or { ok: false, sentence }. The sentence names the item number, never the text.
export function checkTermHelpItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 40) return { ok: false, sentence: 'Term help needs 1 to 40 items.' };
  for (const [i, it] of items.entries()) {
    if (!isObj(it) || typeof it.selector !== 'string' || !SELECTOR.test(it.selector)) return { ok: false, sentence: `Item ${i + 1} has a heading selector that is not allowed.` };
    if (typeof it.term !== 'string' || it.term.trim() === '' || it.term.length > 60) return { ok: false, sentence: `Item ${i + 1} needs a glossary term.` };
    if (it.contains !== undefined && (typeof it.contains !== 'string' || it.contains.trim() === '' || it.contains.length > 60)) return { ok: false, sentence: `Item ${i + 1} has heading text that is not allowed.` };
  }
  return { ok: true };
}

// d: the result of describe(glossary, name), or undefined. -> { ok: true, title, lines, buttonLabel } or { ok: false }. Nothing is guessed for an unknown term.
export function helpContent(d) {
  if (!isObj(d)) return { ok: false };
  const title = text(d.title);
  const meaning = text(d.meaning);
  if (title === '' || meaning === '') return { ok: false };
  const lines = [meaning];
  const example = text(d.example);
  if (example !== '') lines.push(`For example: ${example}`);
  const term = text(d.term);
  if (term !== '' && term.toLowerCase() !== title.toLowerCase()) lines.push(`Other name: ${term}`);
  const see = Array.isArray(d.seeAlso) ? d.seeAlso.map(text).filter((s) => s !== '') : [];
  if (see.length > 0) lines.push(`See also: ${see.join(', ')}`);
  return { ok: true, title, lines, buttonLabel: `What is this? ${title}` };
}
