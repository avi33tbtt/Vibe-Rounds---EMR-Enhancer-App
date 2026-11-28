'use strict';
// Task D19e: two audited READ routes for accepted rule packs and their pins. Guard sets:read, so informaticians can see what they review (ED-116).
// The list never carries the pack body. A pin's state is DERIVED from its review row: pinned, approved or rejected (ED-114). Reads change nothing.
// Prototype. Synthetic data only. Not for clinical use.
const { audit } = require('./audit');
const A = require('./auth');

function mountRulePackReads(app, pool) {
  const guard = A.requirePerm(pool, 'sets:read');
  app.get('/api/rule-packs', guard, async (req, res) => {
    const rulePacks = (await pool.query(`SELECT rp.id, rp.slug, rp.title, rp.class, rp.source_artefact_id, rp.source_version, rp.created_at, u.username AS accepted_by,
        count(pin.id)::int AS pin_count, count(rv.id) FILTER (WHERE rv.decision = 'approve')::int AS approved_count
      FROM rule_packs rp JOIN users u ON u.id = rp.created_by LEFT JOIN rule_pack_pins pin ON pin.rule_pack_id = rp.id LEFT JOIN rule_pack_pin_reviews rv ON rv.pin_id = pin.id
      GROUP BY rp.id, u.username ORDER BY rp.id DESC LIMIT 200`)).rows;
    await audit(pool, req, 'rule_packs.view', 'rule_pack', null, { count: rulePacks.length });
    res.json({ rulePacks });
  });

  app.get('/api/rule-packs/:id', guard, async (req, res) => {
    const id = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    const rp = id && (await pool.query(`SELECT rp.id, rp.slug, rp.title, rp.class, rp.pack, rp.source_artefact_id, rp.source_version, rp.source_checksum, rp.created_at, u.username AS accepted_by
      FROM rule_packs rp JOIN users u ON u.id = rp.created_by WHERE rp.id = $1`, [id])).rows[0];
    if (!rp) return res.status(404).json({ error: 'not_found' });
    const pins = (await pool.query(`SELECT pin.id, pin.pathway_version_id, pin.concepts, pin.created_at, pu.username AS pinned_by,
        CASE rv.decision WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'pinned' END AS state,
        ru.username AS reviewer, rv.reason, rv.created_at AS reviewed_at
      FROM rule_pack_pins pin JOIN users pu ON pu.id = pin.created_by LEFT JOIN rule_pack_pin_reviews rv ON rv.pin_id = pin.id LEFT JOIN users ru ON ru.id = rv.reviewer_id
      WHERE pin.rule_pack_id = $1 ORDER BY pin.id`, [id])).rows;
    await audit(pool, req, 'rule_pack.view', 'rule_pack', id, { pins: pins.length });
    res.json({ rulePack: rp, pins });
  });
}

module.exports = { mountRulePackReads };
