'use strict';
// Task D19d: PIN an accepted rule pack to one PUBLISHED pathway version. Needs import:write and sets:write. Body: { pathwayVersionId } only.
// The pack must name that pathway in its scope and every input concept must be a field concept of a member set version (rule-pack-pin-check.js, ED-112).
// A pin is a claim, not an approval (D19e) and not an enabling; nothing runs (D20). Audit holds ids, counts and a code only. Prototype. Synthetic data only. Not for clinical use.
const { tx } = require('./db');
const { audit } = require('./audit');
const A = require('./auth');
const { checkPin } = require('./rule-pack-pin-check');

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const posInt = v => (Number.isInteger(v) && v >= 1 && v <= 2147483646 ? v : null);

function mountRulePackPin(app, pool) {
  app.post('/api/rule-packs/:id/pins', A.requirePerm(pool, 'import:write'), A.requirePerm(pool, 'sets:write'), async (req, res) => {
    const b0 = isObj(req.body) ? req.body : {}, extra = Object.keys(b0).filter(k => k !== 'pathwayVersionId');
    if (extra.length) return res.status(400).json({ error: 'unknown_field', message: 'These fields cannot be set: ' + extra.slice(0, 10).join(', '), fields: extra.slice(0, 10) });
    const pv = posInt(b0.pathwayVersionId), id = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (pv === null) return res.status(400).json({ error: 'invalid', message: 'pathwayVersionId is required.' });
    if (!id) return res.status(404).json({ error: 'not_found' });
    const out = await tx(pool, async c => {
      const rp = (await c.query('SELECT id, pack FROM rule_packs WHERE id = $1', [id])).rows[0];
      const v = rp && (await c.query('SELECT id, status, source_artefact_id, source_version FROM pathway_versions WHERE id = $1', [pv])).rows[0];
      if (!rp || !v) return { status: 404, body: { error: 'not_found' } };
      const refuse = async (error, message, extra2 = {}) => { await audit(c, req, 'rule_pack.pin_refused', 'rule_pack', id, { pathwayVersionId: pv, reason: error }); return { status: 409, body: { error, message, ...extra2 } }; };
      if (v.status !== 'published') return refuse('not_published', 'Only a published pathway version can be pinned to.');
      if (!v.source_artefact_id) return refuse('no_source', 'This pathway version did not come from a package, so it cannot be pinned to.');
      const fieldConcepts = (await c.query(`SELECT DISTINCT f->>'concept' AS concept FROM pathway_version_steps s JOIN element_set_versions e ON e.id = s.element_set_version_id,
        jsonb_array_elements(CASE WHEN jsonb_typeof(e.definition_json->'fields') = 'array' THEN e.definition_json->'fields' ELSE '[]'::jsonb END) f
        WHERE s.pathway_version_id = $1 AND jsonb_typeof(f->'concept') = 'string'`, [pv])).rows.map(r => r.concept);
      const chk = checkPin({ pack: rp.pack, pathway: { artefactId: v.source_artefact_id, version: v.source_version }, fieldConcepts });
      if (!chk.ok) return refuse(chk.code, chk.code === 'scope_mismatch' ? 'The rule pack does not name this pathway version in its scope.' : 'Some input concepts are not carried by this pathway.', { concepts: chk.concepts });
      if ((await c.query('SELECT 1 FROM rule_pack_pins WHERE rule_pack_id = $1 AND pathway_version_id = $2', [id, pv])).rows[0]) return refuse('already_pinned', 'This rule pack is already pinned to this pathway version.');
      const pin = (await c.query('INSERT INTO rule_pack_pins(rule_pack_id, pathway_version_id, concepts, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [id, pv, JSON.stringify(chk.concepts), req.user.id])).rows[0];
      await audit(c, req, 'rule_pack.pin', 'rule_pack', id, { pinId: pin.id, pathwayVersionId: pv, concepts: chk.concepts.length });
      return { status: 200, body: { pinId: pin.id } };
    });
    res.status(out.status).json(out.body);
  });
}

module.exports = { mountRulePackPin };
