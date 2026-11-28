'use strict';
// Task D19: CCIS package bundle -> reviewable DATA-QUALITY rule pack proposals. Pure: no database, clock, network or random. NOTHING is stored or run.
// A proposal is a draft for a person to look at later (D19a stores, D19b pins to a pathway version); it is never a record, and no rule runs here.
// Rules kept here (docs/RULE-PACK-DESIGN.md sections 7 and 9, ED-6, ED-104):
//  - Every artefact is checked against its CCIS checksum; a mismatch is a blocker and that pack is not read.
//  - The vendored validator must pass every layer it runs. Blockers name layers, rule ids and paths only, never the text itself.
//  - ED-6: class data-quality only; every parameter disabled by default; author differs from reviewer; displayed text is plain.
//  - ED-104: a pack with any blocker is not stageable. Concept keys are NOT checked against the EMR here (D19b does, against the pathway's concept map).
// Prototype. Synthetic data only. Not for clinical use.
const path = require('path');
const { pathToFileURL } = require('url');

const LIMITS = { artefacts: 60, packs: 20, bytes: 1000000 };
const FORMAT = 'ccis-package-bundle/1';
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const arr = v => (Array.isArray(v) ? v : []);
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/, SCHEME = /\b(?:[a-z][a-z0-9+.-]*:\/\/|javascript:|data:|vbscript:)/i;
const plain = s => typeof s === 'string' && s.trim() !== '' && !/[<>]/.test(s) && !CONTROL.test(s) && !SCHEME.test(s);
const norm = s => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').toLowerCase() : '');
const safePath = p => (typeof p === 'string' ? p.replace(/[^\w/.-]/g, '?').slice(0, 80) : '');
const text = s => (typeof s === 'string' ? s : undefined);

class RulePackImportError extends Error { constructor(m) { super(m); this.name = 'RulePackImportError'; } }

let ccis, validator;
const load = async () => {
  const url = f => pathToFileURL(path.join(__dirname, 'vendor', 'ccis', f)).href;
  ccis ||= await import(url('ccis-compile.js'));
  validator ||= await import(url('ccis-validator.js'));
  return { ...ccis, validateArtefact: validator.validateArtefact };
};

// ED-6 policy checks on one pack. Messages name paths and codes only.
function policy(doc, B) {
  const add = (p, code, message) => B.push({ path: p, code, message });
  if (doc.class !== 'data-quality') add('/class', 'class-not-allowed', 'Only data-quality rule packs are accepted (ED-6).');
  arr(doc.parameters).forEach((p, i) => { if (!isObj(p) || p.enabledByDefault !== false) add(`/parameters/${i}/enabledByDefault`, 'parameter-enabled', 'A parameter must arrive disabled.'); });
  const g = isObj(doc.governance) ? doc.governance : {}, author = norm(g.author);
  arr(g.reviewers).forEach((r, i) => { if (author && isObj(r) && norm(r.name) === author) add(`/governance/reviewers/${i}/name`, 'same-person', 'The reviewer is the author.'); });
  const bad = (p, v) => { if (!plain(v)) add(p, 'text-not-plain', 'The text is missing or is not plain text.'); };
  bad('/sourceNote', doc.sourceNote);
  bad('/manifest/name', isObj(doc.manifest) ? doc.manifest.name : undefined);
  arr(doc.parameters).forEach((p, i) => bad(`/parameters/${i}/label`, isObj(p) ? p.label : undefined));
  arr(doc.rules).forEach((r, i) => bad(`/rules/${i}/message/template`, isObj(r) && isObj(r.message) ? r.message.template : undefined));
}

async function parseRulePacks(bundle) {
  if (!isObj(bundle) || bundle.format !== FORMAT) throw new RulePackImportError('This is not a package bundle (format ' + FORMAT + ').');
  const items = bundle.artefacts;
  if (!Array.isArray(items) || !items.length) throw new RulePackImportError('The bundle has no artefacts.');
  if (items.length > LIMITS.artefacts) throw new RulePackImportError(`The bundle has ${items.length} artefacts; at most ${LIMITS.artefacts} are read in one go.`);
  const { canonicalize, checksumOf, validateArtefact } = await load();
  const blockers = [], verified = [], seen = new Set();
  let bytes = 0;
  items.forEach((it, index) => {
    const at = `/artefacts/${index}`, add = (code, message) => blockers.push({ artefact: at, path: '', code, message });
    if (!isObj(it) || !isObj(it.document) || typeof it.checksum !== 'string') return add('artefact-shape', 'The entry needs a checksum and a document.');
    const c = canonicalize(it.document);
    if (!c.ok) return add('not-canonical', 'The document cannot be put in canonical form.');
    bytes += c.text.length;
    if (bytes > LIMITS.bytes) throw new RulePackImportError('The bundle is larger than ' + LIMITS.bytes + ' bytes.');
    const m = isObj(it.document.manifest) ? it.document.manifest : {};
    const isPack = m.type === 'rule-pack';
    if (checksumOf(c.text) !== it.checksum) return isPack ? add('checksum-mismatch', 'The checksum does not match the document. It was not read.') : undefined;
    const id = `${m.id}@${m.version}`;
    if (seen.has(id)) return isPack ? add('duplicate', 'The same artefact id and version appears twice.') : undefined;
    seen.add(id);
    verified.push({ doc: it.document, sum: it.checksum.slice('sha256:'.length), index, isPack });
  });
  const known = verified.map(v => v.doc), packs = [], slugs = new Set();
  const total = items.filter(it => isObj(it) && isObj(it.document) && isObj(it.document.manifest) && it.document.manifest.type === 'rule-pack').length;
  if (total > LIMITS.packs) throw new RulePackImportError(`The bundle has ${total} rule packs; at most ${LIMITS.packs} are read in one go.`);
  for (const { doc, sum, index, isPack } of verified) {
    if (!isPack) continue;
    const B = [], m = doc.manifest, artefact = `/artefacts/${index}`;
    const res = validateArtefact(doc, { known: known.filter(d => d !== doc) });
    for (const [layer, l] of Object.entries(res.layers)) if (l.outcome === 'failed') {
      const ids = [...new Set(l.diagnostics.filter(d => d.severity === 'error').map(d => `${safePath(d.ruleId)}@${safePath(d.path)}`))].slice(0, 6).join(', ');
      B.push({ path: '', code: `validator-${layer}`, message: `The CCIS validator failed layer "${layer}": ${ids}.` });
    }
    policy(doc, B);
    const slug = typeof m.id === 'string' ? m.id.replace(/\./g, '-') : '';
    if (!SLUG_RE.test(slug)) B.push({ path: '/manifest/id', code: 'slug', message: 'The artefact id does not give a valid pack slug.' });
    else if (slugs.has(slug)) B.push({ path: '/manifest/id', code: 'slug-duplicate', message: 'Another pack gives the same slug.' });
    slugs.add(slug);
    packs.push({
      slug, title: text(m.name), class: text(doc.class), ruleCount: arr(doc.rules).length, artefact,
      scope: arr(isObj(doc.scope) ? doc.scope.pathways : []).map(r => (isObj(r) ? text(r.id) : undefined)).filter(Boolean),
      inputs: arr(doc.inputs).filter(isObj).map(i => ({ id: text(i.id), concept: text(i.concept) })),
      parameters: arr(doc.parameters).filter(isObj).map(p => ({ id: text(p.id), kind: text(p.kind) })),
      source: { artefactId: text(m.id), version: text(m.version), checksum: sum }, blockers: B, ready: B.length === 0, pack: doc,
    });
    for (const b of B) blockers.push({ artefact, ...b });
  }
  const counts = { artefacts: items.length, verified: verified.length, packs: packs.length, ready: packs.filter(p => p.ready).length, ignored: verified.filter(v => !v.isPack).length, blockers: blockers.length };
  return { ok: blockers.length === 0 && packs.length > 0, packs, blockers, counts, bundleHash: checksumOf(canonicalize(bundle).text).slice(7) };
}

module.exports = { parseRulePacks, RulePackImportError, LIMITS, FORMAT, policy };
