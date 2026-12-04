// Page shell model (plan row U3.2a): the step list, the current step and the help target. Prototype. Synthetic data only. Not for clinical use.
// MASTER FILE: it lives in the Studio repo (src/shell-model.js). CCIS and the EMR take byte copies (U3.2b, U3.2c); do not edit a copy.
// Pure: no imports, no document, no clock, no storage. Text is returned as data; the view puts it on the page with textContent only.
// An app gives a config: { appName, steps: [{ id, label }], help: { title, lines: [text], target } }.
//   id      the id of the page section the step points at (letters, digits, hyphen), so the link is always "#id".
//   target  the id the Help button will open once the Start here view exists (row U4.1); null until then.

const ID = /^[a-z][a-z0-9-]{0,40}$/;
const MAX_STEPS = 8;
const MAX_TEXT = 200;
const text = (v) => typeof v === 'string' && v.trim() !== '' && v.length <= MAX_TEXT;

export function checkShellConfig(config) {
  const bad = (sentence) => ({ ok: false, sentence });
  if (config === null || typeof config !== 'object') return bad('The page shell has no settings.');
  if (!text(config.appName)) return bad('The page shell needs an app name.');
  if (!Array.isArray(config.steps) || config.steps.length === 0 || config.steps.length > MAX_STEPS) return bad(`The page shell needs 1 to ${MAX_STEPS} steps.`);
  const seen = new Set();
  for (const s of config.steps) {
    if (s === null || typeof s !== 'object' || !ID.test(String(s.id)) || !text(s.label)) return bad('Each step needs a label and an id made of lower-case letters, digits and hyphens.');
    if (seen.has(s.id)) return bad(`The step "${s.id}" appears twice.`);
    seen.add(s.id);
  }
  const h = config.help;
  if (h === null || typeof h !== 'object' || !text(h.title) || !Array.isArray(h.lines) || h.lines.length === 0 || !h.lines.every(text)) return bad('The help text needs a title and at least one short line.');
  if (h.target !== null && !ID.test(String(h.target))) return bad('The help target must be an id or null.');
  return { ok: true };
}

// The first step is current until told otherwise. An unknown id leaves the first step current (never throws).
export function currentStepId(config, id) {
  const ids = config.steps.map((s) => s.id);
  return ids.includes(id) ? id : ids[0];
}

// "#editor" -> "editor"; anything else -> null. Used by the view on a click or a hash change.
export function stepIdFromHash(config, hash) {
  const id = String(hash ?? '').replace(/^#/, '');
  return config.steps.some((s) => s.id === id) ? id : null;
}

// Everything the view draws, as plain data. Throws nothing: a bad config comes back as { ok: false, sentence }.
export function shellModel(config, currentId) {
  const c = checkShellConfig(config);
  if (!c.ok) return c;
  const current = currentStepId(config, currentId);
  return {
    ok: true,
    appName: config.appName,
    current,
    steps: config.steps.map((s, i) => ({ id: s.id, label: s.label, number: i + 1, href: `#${s.id}`, current: s.id === current })),
    help: { title: config.help.title, lines: [...config.help.lines], target: config.help.target === null ? null : `#${config.help.target}` },
  };
}
