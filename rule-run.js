'use strict';
// Task D20: PURE rule runner. No database, clock, network or write. Prototype. Synthetic data only. Not for clinical use.
//   runRulePacks({ envelope, conceptByConceptId, packs, asOf }) -> { results: [{ packId, ok, prompts, notEvaluated, refusal }] }
//  - toContext adds `contextForm` and `local` codes to a COPY of the envelope observations (ED-117). The envelope itself is never changed.
//  - Every parameter is left unsupplied, so it is disabled and a rule that needs one is `notEvaluated` (ED-6, ED-118). Enabling is D23.
//  - A prompt holds the rule id, the pack version and checksum, and record refs, never a value. The runner orders, writes and enables nothing (Studio rule 4).
//  - The vendored ES modules load only through import() (ED-77). One pack refusing, or failing, never stops the others.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/, HEX = /^[0-9a-f]{64}$/, MAX_PACKS = 50;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const byText = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

let mods;
const load = async () => {
  const url = f => pathToFileURL(path.join(__dirname, 'vendor', 'ccis', f)).href;
  mods ||= { rules: await import(url('ccis-rules.js')), bind: await import(url('ccis-rules-bind.js')) };
  return mods;
};

// A copy of the envelope observations in the form the vendored binder reads. A concept id with no plain key gets no code (unknown stays unknown).
function toContext(envelope, conceptByConceptId) {
  const map = isObj(conceptByConceptId) ? conceptByConceptId : {};
  const obs = isObj(envelope) && Array.isArray(envelope.observations) ? envelope.observations : [];
  return {
    contextForm: 'ccis-context/1',
    observations: obs.filter(isObj).map(o => {
      const cid = isObj(o.concept) && typeof o.concept.id === 'string' ? o.concept.id : null;
      const key = cid !== null && Object.hasOwn(map, cid) && typeof map[cid] === 'string' && KEY.test(map[cid]) ? map[cid] : null;
      return { ...o, concept: { ...(isObj(o.concept) ? o.concept : {}), codes: key ? [{ system: 'local', code: key }] : [] } };
    }),
  };
}

async function runRulePacks({ envelope, conceptByConceptId, packs, asOf } = {}) {
  const { rules, bind } = await load();
  const context = toContext(envelope, conceptByConceptId);
  const list = (Array.isArray(packs) ? packs : []).filter(p => isObj(p) && typeof p.id === 'string' && isObj(p.pack)).slice(0, MAX_PACKS).sort((a, b) => byText(a.id, b.id));
  const results = [];
  for (const p of list) {
    const fail = refusal => results.push({ packId: p.id, ok: false, prompts: [], notEvaluated: [], refusal });
    try {
      const b = bind.bindRuleInputs({ pack: p.pack, context });
      if (!b.ok) { fail(b.refusal); continue; }
      const expectedChecksum = typeof p.checksum === 'string' && HEX.test(p.checksum.replace(/^sha256:/, '')) ? 'sha256:' + p.checksum.replace(/^sha256:/, '') : undefined;
      const r = rules.evaluateRulePack({ pack: p.pack, bound: b.bound, asOf, expectedChecksum });   // no `parameters`: all disabled
      if (!r.ok) fail(r.refusal); else results.push({ packId: p.id, ok: true, prompts: r.prompts, notEvaluated: r.notEvaluated, refusal: null });
    } catch (_) { fail('The rule pack could not be run.'); }   // never echo an error message (it could hold pack text)
  }
  return { results };
}

module.exports = { runRulePacks, toContext };
