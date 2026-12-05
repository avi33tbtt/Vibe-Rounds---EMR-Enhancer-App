// Guided tour model (plan row U4.3a): validates a tour, steps through it, and tests a "next when" condition. Prototype. Synthetic data only. Not for clinical use.
// MASTER FILE: it lives in the Studio repo (src/tour-model.js). CCIS and the EMR take byte copies (U4.3c); do not edit a copy.
// Pure: no imports, no clock, no storage, no network. A document is only read, and only when it is handed in.
// A tour is data: { id, title, steps: [{ id, text, target, nextWhen }] }.
//   target    a short selector for the thing to point at (checked against a fixed character set), or null for a step with no pointer.
//   nextWhen  { kind: 'manual' } (the person presses Next), { kind: 'exists' | 'absent', selector }, or { kind: 'text', selector, text } (the text appears there).
// Tour text describes the screen and the steps. It gives no clinical advice (rule of INTEGRATION_UX_PLAN.md). Wording is `draft-unreviewed`.

const ID = /^[a-z][a-z0-9-]{0,40}$/;
const SELECTOR = /^[A-Za-z0-9#._\-[\]="' >:]{1,120}$/;
const MAX = Object.freeze({ steps: 30, title: 80, text: 300, match: 80 });
const str = (v, n) => typeof v === 'string' && v.trim() !== '' && v.length <= n;
const sel = (v) => typeof v === 'string' && SELECTOR.test(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function checkWhen(w) {
  if (!isObj(w)) return false;
  if (w.kind === 'manual') return true;
  if (w.kind === 'exists' || w.kind === 'absent') return sel(w.selector);
  return w.kind === 'text' && sel(w.selector) && str(w.text, MAX.match);
}

// -> { ok: true } or { ok: false, sentence }. The sentence names the step number, never the offending text.
export function checkTour(tour) {
  const bad = (sentence) => ({ ok: false, sentence });
  if (!isObj(tour) || !ID.test(String(tour.id)) || !str(tour.title, MAX.title)) return bad('A tour needs an id and a short title.');
  if (!Array.isArray(tour.steps) || tour.steps.length === 0 || tour.steps.length > MAX.steps) return bad(`A tour needs 1 to ${MAX.steps} steps.`);
  const seen = new Set();
  for (const [i, s] of tour.steps.entries()) {
    const n = i + 1;
    if (!isObj(s) || !ID.test(String(s.id))) return bad(`Step ${n} needs an id made of lower-case letters, digits and hyphens.`);
    if (seen.has(s.id)) return bad(`Step ${n} repeats an earlier id.`);
    seen.add(s.id);
    if (!str(s.text, MAX.text)) return bad(`Step ${n} needs short text.`);
    if (s.target !== null && !sel(s.target)) return bad(`Step ${n} has a target that is not allowed.`);
    if (!checkWhen(s.nextWhen)) return bad(`Step ${n} has a "next when" condition that is not allowed.`);
  }
  return { ok: true };
}

// Everything a view draws for step `index` (clamped to the tour), as plain data. A bad tour comes back as { ok: false, sentence }.
export function tourState(tour, index = 0) {
  const c = checkTour(tour);
  if (!c.ok) return c;
  const total = tour.steps.length;
  const i = Number.isInteger(index) ? Math.min(Math.max(index, 0), total - 1) : 0;
  const s = tour.steps[i];
  return { ok: true, index: i, total, label: `Step ${i + 1} of ${total}`, first: i === 0, last: i === total - 1, step: { id: s.id, text: s.text, target: s.target, nextWhen: s.nextWhen } };
}

// The index after moving by `dir` (1 or -1), never outside the tour.
export const moveIndex = (total, index, dir) => Math.min(Math.max((Number.isInteger(index) ? index : 0) + (dir < 0 ? -1 : 1), 0), Math.max(total - 1, 0));

// Is the condition met on this document? Never throws: a selector the browser cannot read counts as not met. 'manual' is never met by the page.
export function nextWhenMet(doc, nextWhen) {
  try {
    if (!doc || !checkWhen(nextWhen) || nextWhen.kind === 'manual') return false;
    const node = doc.querySelector(nextWhen.selector);
    if (nextWhen.kind === 'exists') return node !== null;
    if (nextWhen.kind === 'absent') return node === null;
    return node !== null && String(node.textContent).includes(nextWhen.text);
  } catch { return false; }
}
