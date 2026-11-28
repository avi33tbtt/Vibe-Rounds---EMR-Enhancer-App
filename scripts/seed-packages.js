'use strict';
// Task D18: import built CCIS packages into the EMR through the REAL import and review routes. SYNTHETIC DATA ONLY. Prototype, not for clinical use.
// Steps, each by the role that owns it (no SQL, nothing deleted): stage the bundle -> accept every ready set proposal -> submit, two approvals, publish ->
// accept the pathway -> publish it. A repeat run is safe: staged, imported and published parts count as done. Blockers are printed as codes only.
// The log never holds artefact text, passwords or checksums. The longitudinal demo seed is a separate script with its own built-in sets (ED-103).
//   npm run packages:seed -- --bundle <file>     (run "npm run seed" first; SEED_PASSWORD in .env as for the other seeds)
const fs = require('fs');
const { client, must } = require('./seed-demo');

const USERS = [['doctor', 'doctor1'], ['admin', 'admin1'], ['inf1', 'informatician1'], ['inf2', 'informatician2']];

async function setPublished(U, setId) {   // set version 1: draft -> submit -> two approvals -> admin publish (the existing rules)
  const base = `/api/element-sets/${setId}/versions/1`;
  for (let i = 0; i < 6; i++) {
    const cur = must(await U.doctor.get(base), [200], 'read set version').version.status;
    if (cur === 'published') return;
    if (cur === 'draft') must(await U.doctor.post(base + '/submit', {}), [200], 'submit set for review');
    else if (cur === 'in_review') { for (const inf of [U.inf1, U.inf2]) { const r = await inf.post(base + '/approve', { reason: 'Imported package content: reviewed as demo content.' }); if (r.status === 200 && r.body.status === 'reviewed') break; } }
    else if (cur === 'reviewed') must(await U.admin.post(base + '/publish', {}), [200], 'publish set');
    else throw new Error(`An imported set version is ${cur}; expected draft, in review, reviewed or published.`);
  }
  throw new Error('An imported set did not reach published.');
}

async function seedPackages({ base, password, bundle, log = () => {} }) {
  const U = {};
  for (const [k, name] of USERS) {
    U[k] = client(base);
    if ((await U[k].post('/api/login', { username: name, password })).status !== 200) throw new Error(`Login as ${name} failed. Run "npm run seed" first and set SEED_PASSWORD in .env to the same password.`);
  }
  const staged = await U.doctor.post('/api/import/packages', bundle);
  let imp;
  if (staged.status === 201) imp = staged.body.import;
  else if (staged.status === 409 && staged.body.importId) imp = must(await U.doctor.get('/api/import/packages/' + staged.body.importId), [200], 'read staged import').import;
  else throw new Error(`Staging failed (${staged.status}): ${(staged.body && (staged.body.message || staged.body.error)) || 'no message'}`);
  const out = { sets: 0, pathways: 0, skipped: [] };
  const sets = (imp.proposals || []).filter(p => p.kind === 'set'), pws = (imp.proposals || []).filter(p => p.kind === 'pathway');
  const skip = p => { out.skipped.push({ kind: p.kind, slug: p.slug, codes: (p.blockers || []).map(b => b.code).slice(0, 5) }); log(`skipped ${p.kind} ${p.slug}: ${(p.blockers || []).map(b => b.code).slice(0, 5).join(', ') || p.status}`); };
  const find = async (path, key, slug) => ((must(await U.doctor.get(path), [200], 'list')[key]) || []).find(x => x.slug === slug);
  for (const p of sets) {
    if (!p.ready) { skip(p); continue; }
    if (p.status === 'staged') {
      const r = await U.doctor.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: p.row_version });
      if (r.status !== 200 && !(r.status === 409 && ['already_imported'].includes(r.body && r.body.error))) throw new Error(`Accepting set ${p.slug} failed (${r.status}): ${(r.body && r.body.error) || 'no message'}`);
    }
    const s = await find('/api/element-sets', 'sets', p.slug);
    if (!s) { skip(p); continue; }
    await setPublished(U, s.id); out.sets++; log(`set ${p.slug} published`);
  }
  for (const p of pws) {
    if (!p.ready) { skip(p); continue; }
    if (p.status === 'staged') {
      const r = await U.doctor.post(`/api/import/package-proposals/${p.id}/accept-pathway`, { rowVersion: p.row_version });
      if (r.status !== 200 && !(r.status === 409 && r.body && r.body.error === 'already_imported')) { log(`pathway ${p.slug} not accepted: ${(r.body && r.body.error) || r.status}`); out.skipped.push({ kind: 'pathway', slug: p.slug, codes: [(r.body && r.body.error) || String(r.status)] }); continue; }
    }
    const pw = await find('/api/pathways', 'pathways', p.slug);
    if (!pw) { skip(p); continue; }
    if (!pw.published_version) must(await U.admin.post(`/api/pathways/${pw.id}/versions/${pw.latest_version}/publish`, {}), [200], 'publish pathway');
    out.pathways++; log(`pathway ${p.slug} published`);
  }
  return out;
}

async function main() {
  const i = process.argv.indexOf('--bundle'), file = i > 0 ? process.argv[i + 1] : null;
  if (!file) throw new Error('Usage: npm run packages:seed -- --bundle <bundle.json>');
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error('Set SEED_PASSWORD in .env (the password the demo users were created with by "npm run seed").');
  const bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { makePool } = require('../db'), { migrate } = require('../migrate'), { createApp } = require('../app');
  const mpool = makePool(process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL);
  await migrate(mpool); await mpool.end();
  const pool = makePool();
  const server = createApp(pool, { quiet: true, limits: { write: { max: 100000 }, loginIp: { max: 100000 }, loginUser: { max: 100000 } } }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try {
    const r = await seedPackages({ base: `http://127.0.0.1:${server.address().port}`, password, bundle, log: console.log });
    console.log(`done: ${r.sets} set(s) and ${r.pathways} pathway(s) published, ${r.skipped.length} skipped`);
  } finally { await new Promise(r => server.close(r)); await pool.end(); }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { seedPackages };
