'use strict';
// Task D22a: POST /api/rule-fires/:id/dismiss. A doctor or admin dismisses ONE logged prompt with a reason (ED-126). Body: { reason } only.
// The audit holds ids and the reason LENGTH, never the reason text. Changes no rule, pack or pin. Prototype. Synthetic data only. Not for clinical use.
const { tx } = require('./db');
const { audit } = require('./audit');
const A = require('./auth');

const BAD_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function mountRuleDismiss(app, pool) {
  app.post('/api/rule-fires/:id/dismiss', A.requirePerm(pool, 'context:read'), async (req, res) => {
    const b = req.body !== null && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}, extra = Object.keys(b).filter(k => k !== 'reason');
    if (extra.length) return res.status(400).json({ error: 'unknown_parameter', message: 'These fields cannot be set: ' + extra.slice(0, 10).join(', ') });
    const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
    if (!reason || reason.length > 1000 || /\u0000/.test(reason) || BAD_SURROGATE.test(reason)) return res.status(400).json({ error: 'invalid', message: 'A reason is required: 1 to 1000 characters of plain text.' });
    const id = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (!id) return res.status(404).json({ error: 'not_found' });
    const out = await tx(pool, async c => {
      const f = (await c.query('SELECT id, case_id FROM rule_fires WHERE id = $1', [id])).rows[0];
      if (!f) return { status: 404, body: { error: 'not_found' } };
      const r = (await c.query('INSERT INTO rule_dismissals(rule_fire_id, reason, dismissed_by) VALUES ($1,$2,$3) ON CONFLICT (rule_fire_id) DO NOTHING RETURNING id', [id, reason, req.user.id])).rows[0];
      if (!r) return { status: 409, body: { error: 'already_dismissed', message: 'This prompt was already dismissed.' } };
      await audit(c, req, 'rule_fire.dismiss', 'case', f.case_id, { fireId: id, caseId: f.case_id, reasonLength: reason.length });
      return { status: 200, body: { dismissalId: r.id } };
    });
    res.status(out.status).json(out.body);
  });
}

module.exports = { mountRuleDismiss };
