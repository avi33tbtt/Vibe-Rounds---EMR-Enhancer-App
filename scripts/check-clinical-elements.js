'use strict';
// Checks every entry of shared/clinical-elements.json against a FHIR terminology server (default https://tx.fhir.org/r4): CodeSystem/$lookup.
//   node scripts/check-clinical-elements.js            report only
//   node scripts/check-clinical-elements.js --write    also set "confirmed": true on entries whose code exists AND whose display matches
// A match means the server's name for the code is the concept we meant. It does NOT replace a clinician's review.
// Needs network access to the terminology server (set TX_HOST to use another). Entries that cannot be checked stay unconfirmed.
const fs = require('fs');
const path = require('path');
const FILE = path.join(__dirname, '..', 'shared', 'clinical-elements.json');
const HOST = (process.env.TX_HOST || 'https://tx.fhir.org/r4').replace(/\/$/, '');
const norm = t => String(t || '').toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Same concept if one name contains the other, or (for drugs) they share the first word.
const same = (mine, theirs) => { const a = norm(mine), b = norm(theirs); return !!a && !!b && (a === b || a.includes(b) || b.includes(a) || a.split(' ')[0] === b.split(' ')[0]); };

async function lookup(system, code) {
  const r = await fetch(`${HOST}/CodeSystem/$lookup?system=${encodeURIComponent(system)}&code=${encodeURIComponent(code)}&_format=json`, { headers: { Accept: 'application/fhir+json' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 404 || r.status === 400) return { state: 'notfound' };
  if (!r.ok) return { state: 'unreachable', why: 'HTTP ' + r.status };
  const j = await r.json();
  const p = (j.parameter || []).find(x => x.name === 'display');
  return p && p.valueString ? { state: 'found', display: p.valueString } : { state: 'notfound' };
}
(async () => {
  const write = process.argv.includes('--write');
  const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const n = { match: 0, differs: 0, notfound: 0, unreachable: 0 };
  for (const e of doc.elements) {
    let r;
    try { r = await lookup(e.standard.system, e.standard.code); } catch (x) { r = { state: 'unreachable', why: x.message }; }
    let tag;
    if (r.state === 'found' && same(e.standard.display, r.display)) { tag = 'MATCH'; n.match++; if (write) e.confirmed = true; }
    else if (r.state === 'found') { tag = 'DIFFERS'; n.differs++; }
    else if (r.state === 'notfound') { tag = 'NOT FOUND'; n.notfound++; }
    else { tag = 'UNREACHABLE'; n.unreachable++; }
    console.log(`${tag.padEnd(11)} ${e.kind.padEnd(8)} ${e.key.padEnd(20)} ${e.standard.code.padEnd(10)} mine: ${e.standard.display}` + (r.display ? `  |  server: ${r.display}` : '') + (r.why ? `  (${r.why})` : ''));
  }
  console.log('\n' + JSON.stringify(n) + ' of ' + doc.elements.length + (write ? ' (confirmed=true written for MATCH entries)' : ' (nothing written; use --write to confirm the MATCH entries)'));
  if (write) fs.writeFileSync(FILE, JSON.stringify(doc, null, 1) + '\n');
  process.exit(n.differs || n.notfound || n.unreachable ? 1 : 0);
})();
