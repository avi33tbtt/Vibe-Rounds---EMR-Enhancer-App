'use strict';
// Shared by the Studio chain tests from G3c1b on (copied from studio-map.test.js; older tests stay as they are). Needs PostgreSQL. Synthetic data only.
const fs = require('node:fs');
const path = require('node:path');
const { client, reviewers } = require('./helpers');
const { openCase, publishPathway } = require('../scripts/studio-bundle-run');
const { exportEnvelope } = require('../scripts/demo-bridge');

const BUNDLE_FILE = path.join(__dirname, 'fixtures', 'studio', 'dm-ckd-package-bundle.json');
const BUNDLE = JSON.parse(fs.readFileSync(BUNDLE_FILE, 'utf8'));
const PW = 'test-password-1';

// Stage, accept, review and publish the dm-ckd bundle, open a case, enter `obs` ([slug, fieldKey, value, effectiveAt]), export the envelope to outDir.
async function buildChain(env, { obs, outDir, name, mrn }) {
  const as = async u => { const c = client(env.base); if ((await c.login(u)).status !== 200) throw new Error('login ' + u); return c; };
  const R = await reviewers(env.base), doctor = await as('doctor1'), admin = await as('admin1');
  const props = (await doctor.post('/api/import/packages', BUNDLE)).body.import.proposals;
  for (const p of props.filter(x => x.kind === 'set')) {
    const id = (await doctor.post(`/api/import/package-proposals/${p.id}/accept`, { rowVersion: 1 })).body.setId;
    await doctor.post(`/api/element-sets/${id}/versions/1/submit`, {});
    for (const inf of [R.inf1, R.inf2]) { const r = await inf.post(`/api/element-sets/${id}/versions/1/approve`, { reason: 'Test approval' }); if (r.body && r.body.status === 'reviewed') break; }
    const pub = await admin.post(`/api/element-sets/${id}/versions/1/publish`, {}); if (pub.status !== 200) throw new Error('set publish ' + pub.status);
  }
  let pid; for (const p of props.filter(x => x.kind === 'pathway')) { const a = await doctor.post(`/api/import/package-proposals/${p.id}/accept-pathway`, { rowVersion: 1 }); if (p.slug === 'dm-ckd') pid = a.body.pathwayId; }
  await publishPathway({ admin, pathwayId: pid });
  const c = await openCase({ doctor, pathwayId: pid, title: 'Chain case', name, mrn });
  const sets = Object.fromEntries((await env.pool.query('SELECT a.id, s.slug FROM case_applied_sets a JOIN element_sets s ON s.id = a.element_set_id WHERE a.case_id = $1', [c.caseId])).rows.map(r => [r.slug, r.id]));
  const post = await doctor.post(`/api/cases/${c.caseId}/observations`, { observations: obs.map(([slug, fieldKey, value, effectiveAt]) => ({ appliedSetId: sets[slug], fieldKey, value, effectiveAt, sourceType: 'clinician' })) });
  if (post.status !== 201) throw new Error('observations ' + post.status);
  const exp = await exportEnvelope({ base: env.base, username: 'doctor1', password: PW, caseId: c.caseId, outDir });
  return { doctor, caseId: c.caseId, exp, PW };
}
module.exports = { buildChain, BUNDLE, BUNDLE_FILE, PW };
