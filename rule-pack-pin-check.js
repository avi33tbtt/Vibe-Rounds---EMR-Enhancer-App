'use strict';
// Task D19d: pure check of a rule pack against ONE pathway version (ED-112). No database, clock or network.
//   checkPin({ pack, pathway: { artefactId, version }, fieldConcepts }) -> { ok: true, concepts } | { ok: false, code, concepts }
//  - scope_mismatch: pack.scope.pathways has no entry with that artefact id and version.
//  - concept_not_in_pathway: an input concept is not the `concept` of any field of a member set version. `concepts` lists at most 20 PLAIN keys; a key that is not plain is counted but never echoed.
// Prototype. Synthetic data only. Not for clinical use.
const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/, MAX_LIST = 20;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function checkPin({ pack, pathway, fieldConcepts } = {}) {
  const scope = isObj(pack) && isObj(pack.scope) && Array.isArray(pack.scope.pathways) ? pack.scope.pathways : [];
  if (!isObj(pathway) || !scope.some(p => isObj(p) && p.id === pathway.artefactId && p.version === pathway.version)) return { ok: false, code: 'scope_mismatch', concepts: [] };
  const have = new Set((Array.isArray(fieldConcepts) ? fieldConcepts : []).filter(c => typeof c === 'string'));
  const inputs = isObj(pack) && Array.isArray(pack.inputs) ? pack.inputs.filter(isObj).map(i => i.concept) : [];
  const missing = inputs.filter(c => typeof c !== 'string' || !KEY.test(c) || !have.has(c));
  if (missing.length) return { ok: false, code: 'concept_not_in_pathway', concepts: [...new Set(missing.filter(c => typeof c === 'string' && KEY.test(c)))].sort().slice(0, MAX_LIST) };
  return { ok: true, concepts: [...new Set(inputs)].sort() };
}

module.exports = { checkPin };
