'use strict';
// Row G3c (Studio tracker): the EMR half of the native path for a Studio-built pathway. SYNTHETIC DATA ONLY. Prototype, not for clinical use.
// publish an accepted pathway draft, open a case on it, export the envelope, import a run record that names that case and export.
// Reuses demo-bridge.js. The record is a file you supply (a CCIS fixture in the test); the real CCIS CLI run is row G3c1. No FHIR on this path (ED-20).
const fs = require('fs');
const path = require('path');
const { exportEnvelope, importRun } = require('./demo-bridge');

const fail = (what, r) => { throw new Error(`${what} failed (${r.status}): ${(r.body && (r.body.error || r.body.message)) || 'no message'}`); };

async function publishPathway({ admin, pathwayId, version = 1 }) {
  const r = await admin.post(`/api/pathways/${pathwayId}/versions/${version}/publish`, {});
  if (r.status !== 200) fail('Pathway publish', r);
  return r.body;
}

async function openCase({ doctor, pathwayId, version = 1, title, name, mrn }) {
  const p = await doctor.post('/api/patients', { name, mrn, dob: '1980-01-01', sex: 'F' });
  if (p.status !== 201) fail('Patient create', p);
  const c = await doctor.post(`/api/patients/${p.body.patient.id}/cases`, { title });
  if (c.status !== 201) fail('Case create', c);
  const a = await doctor.post(`/api/cases/${c.body.case.id}/applied-pathways`, { pathwayId, version });
  if (a.status !== 201) fail('Pathway apply', a);
  return { caseId: c.body.case.id, appliedSetIds: a.body.appliedSets.map(s => s.id) };
}

// Export, stamp the record with this case ref and this export hash (a copy in outDir; the source file is never changed), import.
async function runWithRecord({ base, username = 'doctor1', password, caseId, outDir, recordFile, runId }) {
  const exp = await exportEnvelope({ base, username, password, caseId, outDir });
  const ref = JSON.parse(fs.readFileSync(exp.path, 'utf8')).case.ref;
  const record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
  if (runId) record.id = runId;
  record.snapshot.case = { ref };
  record['x-envelopeSha256'] = exp.sha256;
  const recordPath = path.join(outDir, `run-record-case-${caseId}.json`);
  fs.writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n');
  const imp = await importRun({ base, username, password, caseId, recordPath });
  return { envelopePath: exp.path, envelopeSha256: exp.sha256, recordPath, ...imp };
}

module.exports = { publishPathway, openCase, runWithRecord };

if (require.main === module) {
  (async () => {
    const [caseId, recordFile] = process.argv.slice(2);
    if (!caseId || !recordFile) throw new Error('Usage: node scripts/studio-bundle-run.js <case id> <record file>   (the server must be running)');
    const password = process.env.SEED_PASSWORD;
    if (!password) throw new Error('Set SEED_PASSWORD (the password the demo users were created with).');
    const base = process.env.DEMO_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
    const r = await runWithRecord({ base, username: process.env.DEMO_USER || 'doctor1', password, caseId, outDir: process.env.DEMO_OUT_DIR || 'demo-out', recordFile });
    console.log(r.alreadyImported ? `Already imported: run ${r.runId} (${r.status}).` : `Imported run ${r.runId} (${r.status}).`);
  })().catch(e => { console.error(e.message); process.exit(1); });
}
