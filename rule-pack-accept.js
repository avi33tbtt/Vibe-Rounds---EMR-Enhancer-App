'use strict';
// Task D19b: accept ONE staged, ready rule pack as an INERT draft row in rule_packs (ED-107). Needs import:write and sets:write. Body: { rowVersion } only.
// Nothing staged is trusted (ED-109): the stored pack is re-checked here (checksum and the ED-6 policy of rule-pack-import.js). Accepting creates no pin, enables no parameter and runs nothing (D19d, D20).
// Audit holds ids, a slug and checksums only: never a title, a message or a parameter label. Prototype. Synthetic data only. Not for clinical use.
const path = require('path');
const { pathToFileURL } = require('url');
const { tx } = require('./db');
const { audit } = require('./audit');
const A = require('./auth');
const { policy } = require('./rule-pack-import');

const HEX = /^[0-9a-f]{64}$/, SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/, MAX_RULES = 20;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const posInt = v => (Number.isInteger(v) && v >= 1 && v <= 2147483646 ? v : null);
let compile;
const sumOf = async doc => {
  compile ||= await import(pathToFileURL(path.join(__dirname, 'vendor', 'ccis', 'ccis-compile.js')).href);
  const c = compile.canonicalize(doc);
  return c.ok ? compile.checksumOf(c.text).replace(/^sha256:/, '') : null;
};

function mountRulePackAccept(app, pool) {
  app.post('/api/import/rule-pack-proposals/:id/accept', A.requirePerm(pool, 'import:write'), A.requirePerm(pool, 'sets:write'), async (req, res) => {
    const b0 = isObj(req.body) ? req.body : {}, extra = Object.keys(b0).filter(k => k !== 'rowVersion');
    if (extra.length) return res.status(400).json({ error: 'unknown_field', message: 'These fields cannot be set: ' + extra.slice(0, 10).join(', '), fields: extra.slice(0, 10) });
    const rv = posInt(b0.rowVersion), id = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (rv === null) return res.status(400).json({ error: 'invalid', message: 'rowVersion is required (the version you loaded).' });
    if (!id) return res.status(404).json({ error: 'not_found' });
    const out = await tx(pool, async c => {
      const p = (await c.query('SELECT id, import_id, slug, body, ready, status, row_version FROM rule_pack_proposals WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!p) return { status: 404, body: { error: 'not_found' } };
      if (p.status !== 'staged') return { status: 409, body: { error: 'proposal_final', message: 'This proposal was already ' + p.status + '.', currentRowVersion: p.row_version } };
      if (p.row_version !== rv) return { status: 409, body: { error: 'version_conflict', message: 'This proposal was changed by someone else. Reload it and try again.', currentRowVersion: p.row_version } };
      if (!p.ready) return { status: 409, body: { error: 'not_ready', message: 'This proposal has blockers. It cannot be accepted.' } };
      const refuse = async (status, error, message) => { await audit(c, req, 'import.rule_pack_accept_refused', 'rule_pack_import', p.import_id, { proposalId: id, reason: error }); return { status, body: { error, message } }; };
      const b = p.body, src = isObj(b) ? b.source : null, pack = isObj(b) ? b.pack : null, B = [];
      const title = pack && isObj(pack.manifest) ? pack.manifest.name : undefined;
      if (pack) policy(pack, B);
      if (!pack || b.slug !== p.slug || !SLUG.test(p.slug) || !isObj(src) || !HEX.test(src.checksum || '') || typeof src.artefactId !== 'string' || typeof src.version !== 'string'
          || typeof title !== 'string' || title.trim().length < 1 || title.length > 200 || !Array.isArray(pack.rules) || pack.rules.length > MAX_RULES || B.length || (await sumOf(pack)) !== src.checksum)
        return refuse(422, 'invalid_rule_pack', 'The staged content is not a valid data-quality rule pack. It was not accepted.');
      if ((await c.query('SELECT 1 FROM rule_packs WHERE source_artefact_id = $1 AND source_version = $2 AND source_checksum = $3', [src.artefactId, src.version, src.checksum])).rows[0])
        return refuse(409, 'already_imported', 'This artefact version was imported before.');
      if ((await c.query('SELECT 1 FROM rule_packs WHERE slug = $1', [p.slug])).rows[0]) return refuse(409, 'slug_taken', 'A rule pack with that slug already exists. A new version from a package is not built yet.');
      const row = (await c.query(`INSERT INTO rule_packs(slug, title, class, pack, source_artefact_id, source_version, source_checksum, created_by) VALUES ($1,$2,'data-quality',$3,$4,$5,$6,$7) RETURNING id`,
        [p.slug, title.trim(), JSON.stringify(pack), src.artefactId, src.version, src.checksum, req.user.id])).rows[0];
      await c.query(`UPDATE rule_pack_proposals SET status = 'accepted', row_version = row_version + 1, accepted_by = $2, accepted_at = clock_timestamp(), accepted_ref = $3 WHERE id = $1`, [id, req.user.id, row.id]);
      await audit(c, req, 'import.rule_pack_accept', 'rule_pack_import', p.import_id, { proposalId: id, rulePackId: row.id, slug: p.slug, sourceChecksum: src.checksum });
      return { status: 200, body: { rulePackId: row.id } };
    });
    res.status(out.status).json(out.body);
  });
}

module.exports = { mountRulePackAccept };
