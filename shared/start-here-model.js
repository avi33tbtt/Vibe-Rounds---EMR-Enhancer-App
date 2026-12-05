// "Start here" cards (plan row U4.1a): pure, data-driven. Prototype. Synthetic data only. Not for clinical use.
// MASTER FILE: it lives in the Studio repo (src/start-here-model.js). CCIS and the EMR take byte copies (U4.1b, U4.1c); do not edit a copy.
// No imports, no document, no clock, no storage. A card is data: { id, title, summary, section, tour }.
//   section  the id of a part of THIS page the card links to (shown as "#id"), or null.
//   tour     the id of the tour this card starts, or null. A tour is offered only when its id is in `ready`; otherwise the card says it is not ready yet.
// Card text describes who the card is for and where to go. It gives no clinical advice. Wording is `draft-unreviewed`.
const ID = /^[a-z][a-z0-9-]{0,40}$/;
const MAX = Object.freeze({ cards: 6, title: 60, summary: 220 });
const str = (v, n) => typeof v === 'string' && v.trim() !== '' && v.length <= n;
const idOk = (v) => typeof v === 'string' && ID.test(v);
const clean = (v) => String(v).replace(/[\u0000-\u001f\u007f]/g, ' ');

// -> { ok: true } or { ok: false, sentence }. The sentence names the card number, never the text.
export function checkCards(config) {
  const bad = (sentence) => ({ ok: false, sentence });
  if (config === null || typeof config !== 'object' || !Array.isArray(config.cards) || config.cards.length === 0 || config.cards.length > MAX.cards) return bad(`The start page needs 1 to ${MAX.cards} cards.`);
  const seen = new Set();
  for (const [i, c] of config.cards.entries()) {
    const n = i + 1;
    if (c === null || typeof c !== 'object' || !idOk(c.id) || seen.has(c.id)) return bad(`Card ${n} needs its own id made of lower-case letters, digits and hyphens.`);
    seen.add(c.id);
    if (!str(c.title, MAX.title) || !str(c.summary, MAX.summary)) return bad(`Card ${n} needs a short title and a short sentence.`);
    if (c.section !== null && !idOk(c.section)) return bad(`Card ${n} has a link that is not allowed.`);
    if (c.tour !== null && !idOk(c.tour)) return bad(`Card ${n} has a tour id that is not allowed.`);
  }
  return { ok: true };
}

// What a view draws: [{ id, title, summary, href, tour: { id, ready } | null }]. `ready` is a list of tour ids that can start now.
export function startCards(config, ready = []) {
  const c = checkCards(config);
  if (!c.ok) return c;
  const on = new Set(Array.isArray(ready) ? ready.filter((x) => typeof x === 'string') : []);
  return { ok: true, cards: config.cards.map((k) => ({ id: k.id, title: clean(k.title), summary: clean(k.summary), href: k.section === null ? null : `#${k.section}`, tour: k.tour === null ? null : { id: k.tour, ready: on.has(k.tour) } })) };
}
