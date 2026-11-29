'use strict';
// Row G3c1a (Studio tracker): map a real EMR context envelope to the CCIS names of the Studio bundle it was imported from. SYNTHETIC DATA ONLY. Prototype, not for clinical use.
// Pure: no database, no files, no clock, no network. The input is never changed; a mapped copy is returned.
// Nothing is guessed: ids come from `x-source` and from the bundle's own fields (`key` kebab-cased as CCIS does, `x-emrFieldId`), never from similar labels (ED-202).
// Errors carry a code and an id only, never a value. The EMR field id rule is the one of package-import.js: `x-emrFieldId`, else `key`.
const { seg } = require('../envelope');

// The CCIS rule for a field's concept id: `<element>.<kebab(key)>` (CCIS ccis-bind.js lines 57 and 140). Same one line, not imported.
const kebab = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
const KINDS = ['integer', 'quantity', 'boolean', 'string', 'datetime'];
const fail = (code, id) => { throw new Error(`${code} ${String(id).slice(0, 80).replace(/[^\w.@-]/g, '?')}`); };

function mapStudioEnvelope(envelope, bundle) {
  const out = structuredClone(envelope);
  const arts = new Map();
  for (const a of (bundle && bundle.artefacts) || []) { const m = a && a.document && a.document.manifest; if (m && typeof m.id === 'string') arts.set(m.id, a.document); }
  const bySlug = new Map();                                        // EMR slug -> CCIS artefact id, from the applied elements

  const mapApplied = (list, isElement) => {
    for (const x of list) {
      const s = x['x-source'];
      if (!s || typeof s.artefactId !== 'string' || typeof s.version !== 'string') fail('G3C1-NO-SOURCE', x.id);
      if (!arts.has(s.artefactId)) fail('G3C1-NOT-IN-BUNDLE', s.artefactId);
      if (isElement) bySlug.set(x.id, s.artefactId);
      x.id = s.artefactId; x.version = s.version; delete x['x-source'];
    }
  };
  mapApplied(out.applied.elements, true);
  mapApplied(out.applied.pathways, false);

  for (const o of out.observations) {
    const cid = o.concept.id, dot = cid.indexOf('.');
    const artefactId = dot > 0 ? bySlug.get(cid.slice(0, dot)) : undefined;
    const field = artefactId === undefined ? undefined : (arts.get(artefactId).fields || []).find(f => f && seg(typeof f['x-emrFieldId'] === 'string' ? f['x-emrFieldId'] : f.key) === cid.slice(dot + 1));
    if (!field || typeof field.key !== 'string') fail('G3C1-NO-FIELD', cid);
    if (!KINDS.includes(o.kind)) fail('G3C1-KIND', cid);
    o.concept.id = artefactId + '.' + kebab(field.key);
  }
  return out;
}

module.exports = { mapStudioEnvelope };
