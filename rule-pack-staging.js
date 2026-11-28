'use strict';
// Task D19a: stage a rule pack bundle as PROPOSALS (stage, list, read one, reject one). Staging creates no rule, no pin and no clinical record, and runs nothing.
// The parser is rule-pack-import.js (D19, pure, unchanged). The person is the session user, never a value from the file. The raw bundle is never stored.
// A bundle with blockers IS staged so a person can read them (ready false); a bundle with no rule pack is refused (400). The same bundle (same hash) is staged once: a second try gives 409.
// Audit rows hold counts, ids and a hash only: never titles, messages or reasons. import:write guards all routes. There is no accept route here (D19b). ED-105, ED-106.
// Prototype. Synthetic data only. Not for clinical use.
const express = require('express');
const { tx } = require('./db');
const { audit } = require('./audit');
const A = require('./auth');
const { parseRulePacks, RulePackImportError } = require('./rule-pack-import');

const BODY_LIMIT = '2mb', MAX_LIST = 50, MAX_REASON = 1000;
const isRulePackStagePath = p => p === '/api/import/rule-packs';
const BAD_CHARS = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const bad = (res, message) => res.status(400).json({ error: 'invalid', message });
const idParam = v => (/^\d{1,9}$/.test(String(v)) && +v >= 1 ? +v : null);
const posInt = v => (Number.isInteger(v) && v >= 1 && v <= 2147483646 ? v : null);
const text = (v, max) => typeof v === 'string' && v.trim().length >= 1 && v.length <= max && !BAD_CHARS.test(v);
function strict(body, allowed) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const extra = Object.keys(b).filter(k => !allowed.includes(k));
  return extra.length ? { error: { error: 'unknown_field', message: 'These fields cannot be set: ' + extra.slice(0, 10).join(', '), fields: extra.slice(0, 10) } } : { body: b };
}

function mountRulePackStaging(app, pool) {
  const PCOLS = `p.id, p.import_id, p.key, p.slug, p.blockers, p.ready, p.status, p.row_version, ru.username AS rejected_by, p.rejected_at, p.reject_reason`;
  const PFROM = `FROM rule_pack_proposals p LEFT JOIN users ru ON ru.id = p.rejected_by`;
  const ICOLS = `i.id, i.bundle_hash, i.summary, i.blockers, su.username AS staged_by, i.staged_at`;
  const IFROM = `FROM rule_pack_imports i JOIN users su ON su.id = i.staged_by`;
  const load = async (c, id) => {          // the read-one route is the only one that returns the pack body (ED-106)
    const imp = (await c.query(`SELECT ${ICOLS} ${IFROM} WHERE i.id = $1`, [id])).rows[0];
    if (!imp) return null;
    imp.proposals = (await c.query(`SELECT ${PCOLS}, p.body ${PFROM} WHERE p.import_id = $1 ORDER BY p.id`, [id])).rows;
    return imp;
  };
  const guard = A.requirePerm(pool, 'import:write');

  // The route-level parser comes AFTER the permission guard, so a signed-out or forbidden caller never makes the server read a large body.
  app.post('/api/import/rule-packs', guard, express.json({ limit: BODY_LIMIT }), async (req, res) => {
    let r;
    try { r = await parseRulePacks(req.body); }
    catch (e) {
      if (!(e instanceof RulePackImportError)) throw e;
      await audit(pool, req, 'import.rule_pack_refused', 'rule_pack_import', null, { reason: 'not_a_readable_bundle' });
      return res.status(400).json({ error: 'invalid_package', message: e.message });
    }
    if (!r.packs.length) {
      await audit(pool, req, 'import.rule_pack_refused', 'rule_pack_import', null, { reason: 'no_rule_pack', blockers: r.blockers.length });
      return res.status(400).json({ error: 'invalid_package', message: 'No rule pack in this bundle could be read.', blockers: r.blockers.slice(0, 50) });
    }
    const out = await tx(pool, async c => {
      const dup = (await c.query('SELECT id FROM rule_pack_imports WHERE bundle_hash = $1', [r.bundleHash])).rows[0];
      if (dup) return { status: 409, body: { error: 'already_staged', message: 'This bundle was staged before.', importId: dup.id } };
      const id = (await c.query('INSERT INTO rule_pack_imports(bundle_hash, summary, blockers, staged_by) VALUES ($1,$2,$3,$4) RETURNING id',
        [r.bundleHash, JSON.stringify(r.counts), JSON.stringify(r.blockers), req.user.id])).rows[0].id;
      for (const p of r.packs) {
        const blockers = Array.isArray(p.blockers) ? p.blockers : [];
        await c.query('INSERT INTO rule_pack_proposals(import_id, key, slug, body, blockers, ready) VALUES ($1,$2,$3,$4,$5,$6)',
          [id, `pack${p.artefact || '#' + id}`.slice(0, 80), String(p.slug || 'unnamed').slice(0, 80), JSON.stringify(p), JSON.stringify(blockers), blockers.length === 0]);
      }
      await audit(c, req, 'import.rule_pack_stage', 'rule_pack_import', id, { hash: r.bundleHash, ...r.counts });
      return { status: 201, body: { import: await load(c, id) } };
    });
    res.status(out.status).json(out.body);
  });

  app.get('/api/import/rule-packs', guard, async (req, res) => {
    const imports = (await pool.query(`SELECT ${ICOLS},
        count(p.id) FILTER (WHERE p.status = 'staged')::int AS staged_count, count(p.id) FILTER (WHERE p.status = 'rejected')::int AS rejected_count, count(p.id) FILTER (WHERE p.status = 'accepted')::int AS accepted_count
      ${IFROM} LEFT JOIN rule_pack_proposals p ON p.import_id = i.id GROUP BY i.id, su.username ORDER BY i.id DESC LIMIT ${MAX_LIST}`)).rows;
    await audit(pool, req, 'import.rule_packs_view', 'rule_pack_import', null, { count: imports.length });
    res.json({ imports });
  });

  app.get('/api/import/rule-packs/:id', guard, async (req, res) => {
    const id = idParam(req.params.id);
    if (!id) return res.status(404).json({ error: 'not_found' });
    const imp = await load(pool, id);
    if (!imp) return res.status(404).json({ error: 'not_found' });
    await audit(pool, req, 'import.rule_pack_view', 'rule_pack_import', id, { proposals: imp.proposals.length });
    res.json({ import: imp });
  });

  app.post('/api/import/rule-pack-proposals/:id/reject', guard, async (req, res) => {
    const s = strict(req.body, ['reason', 'rowVersion']);
    if (s.error) return res.status(400).json(s.error);
    const id = idParam(req.params.id), rv = posInt(s.body.rowVersion);
    if (!text(s.body.reason, MAX_REASON)) return bad(res, `A reason of 1 to ${MAX_REASON} characters is required.`);
    if (rv === null) return bad(res, 'rowVersion is required (the version you loaded).');
    if (!id) return res.status(404).json({ error: 'not_found' });
    const out = await tx(pool, async c => {
      const p = (await c.query('SELECT id, import_id, status, row_version FROM rule_pack_proposals WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!p) return { status: 404, body: { error: 'not_found' } };
      if (p.status !== 'staged') return { status: 409, body: { error: 'proposal_final', message: 'This proposal was already ' + p.status + '.', currentRowVersion: p.row_version } };
      if (p.row_version !== rv) return { status: 409, body: { error: 'version_conflict', message: 'This proposal was changed by someone else. Reload it and try again.', currentRowVersion: p.row_version } };
      const reason = s.body.reason.trim();
      await c.query(`UPDATE rule_pack_proposals SET status = 'rejected', row_version = row_version + 1, rejected_by = $2, rejected_at = clock_timestamp(), reject_reason = $3 WHERE id = $1`, [id, req.user.id, reason]);
      await audit(c, req, 'import.rule_pack_proposal_reject', 'rule_pack_import', p.import_id, { proposalId: id, length: reason.length, rowVersion: rv + 1 });
      return { status: 200, body: { proposal: (await c.query(`SELECT ${PCOLS} ${PFROM} WHERE p.id = $1`, [id])).rows[0] } };
    });
    res.status(out.status).json(out.body);
  });
}

module.exports = { mountRulePackStaging, isRulePackStagePath };
