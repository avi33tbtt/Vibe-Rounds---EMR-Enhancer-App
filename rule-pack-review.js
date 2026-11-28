'use strict';
// Task D19e: approve or reject a rule pack PIN. Needs sets:review (informatician). Body: { reason } only.
// One decision per pin; never the pinner or the pack's accepter (ED-114); a reject is final (ED-115). Approving enables nothing and runs nothing.
// The audit holds ids, the decision and the reason LENGTH, never the reason text. Prototype. Synthetic data only. Not for clinical use.
const { tx } = require('./db');
const { audit } = require('./audit');
const A = require('./auth');

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const BAD_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function mountRulePackReview(app, pool) {
  for (const decision of ['approve', 'reject']) {
    app.post(`/api/rule-pack-pins/:id/${decision}`, A.requirePerm(pool, 'sets:review'), async (req, res) => {
      const b = isObj(req.body) ? req.body : {}, extra = Object.keys(b).filter(k => k !== 'reason');
      if (extra.length) return res.status(400).json({ error: 'unknown_field', message: 'These fields cannot be set: ' + extra.slice(0, 10).join(', '), fields: extra.slice(0, 10) });
      const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
      if (!reason || reason.length > 1000 || /\u0000/.test(reason) || BAD_SURROGATE.test(reason)) return res.status(400).json({ error: 'invalid', message: 'A reason is required: 1 to 1000 characters of plain text.' });
      const id = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
      if (!id) return res.status(404).json({ error: 'not_found' });
      const out = await tx(pool, async c => {
        const p = (await c.query('SELECT pin.id, pin.rule_pack_id, pin.created_by AS pinner, rp.created_by AS accepter FROM rule_pack_pins pin JOIN rule_packs rp ON rp.id = pin.rule_pack_id WHERE pin.id = $1', [id])).rows[0];
        if (!p) return { status: 404, body: { error: 'not_found' } };
        const refuse = async (error, message) => { await audit(c, req, 'rule_pack_pin.review_refused', 'rule_pack', p.rule_pack_id, { pinId: id, decision, reason: error }); return { status: 409, body: { error, message } }; };
        if (req.user.id === p.pinner) return refuse('own_pin', 'You pinned this rule pack, so you cannot review the pin.');
        if (req.user.id === p.accepter) return refuse('own_accept', 'You accepted this rule pack, so you cannot review its pin.');
        // emr_app has no UPDATE grant, so no row lock: the UNIQUE(pin_id) constraint decides a race, and ON CONFLICT turns it into already_decided
        const r = (await c.query('INSERT INTO rule_pack_pin_reviews(pin_id, reviewer_id, decision, reason) VALUES ($1,$2,$3,$4) ON CONFLICT (pin_id) DO NOTHING RETURNING id', [id, req.user.id, decision, reason])).rows[0];
        if (!r) return refuse('already_decided', 'This pin already has a decision.');
        await audit(c, req, 'rule_pack_pin.' + decision, 'rule_pack', p.rule_pack_id, { pinId: id, reviewId: r.id, reasonLength: reason.length });
        return { status: 200, body: { reviewId: r.id } };
      });
      res.status(out.status).json(out.body);
    });
  }
}

module.exports = { mountRulePackReview };
