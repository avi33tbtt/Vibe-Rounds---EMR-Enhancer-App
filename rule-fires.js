'use strict';
// Task D21: GET /api/cases/:id/rule-fires. The latest 200 rule prompts logged for one case (rule id, pack, version, checksum, record refs). Read only, audited by count.
// No value and no message text is stored or returned (ED-125). Prototype. Synthetic data only. Not for clinical use.
const { audit } = require('./audit');
const A = require('./auth');

function mountRuleFires(app, pool) {
  app.get('/api/cases/:id/rule-fires', A.requirePerm(pool, 'context:read'), async (req, res) => {
    const extra = Object.keys(req.query);
    if (extra.length) return res.status(400).json({ error: 'unknown_parameter', message: 'This route takes no parameters: ' + extra.slice(0, 5).join(', ') });
    const caseId = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (!caseId || !(await pool.query('SELECT 1 FROM clinical_cases WHERE id = $1', [caseId])).rows.length) return res.status(404).json({ error: 'not_found' });
    const ruleFires = (await pool.query(`SELECT f.id, f.rule_id AS "ruleId", f.rule_pack_id AS "packId", f.pack_version AS "packVersion", f.pack_checksum AS "packChecksum", f.record_refs AS "recordRefs",
        f.run_sha256 AS "runSha256", u.username AS "firedBy", f.fired_at AS "firedAt",
        CASE WHEN d.id IS NULL THEN NULL ELSE jsonb_build_object('by', du.username, 'at', d.dismissed_at, 'reason', d.reason) END AS dismissed
      FROM rule_fires f JOIN users u ON u.id = f.fired_by LEFT JOIN rule_dismissals d ON d.rule_fire_id = f.id LEFT JOIN users du ON du.id = d.dismissed_by WHERE f.case_id = $1 ORDER BY f.id DESC LIMIT 200`, [caseId])).rows;
    await audit(pool, req, 'rule_fires.view', 'case', caseId, { count: ruleFires.length });
    res.set('Cache-Control', 'no-store').json({ caseId, ruleFires });
  });
}

module.exports = { mountRuleFires };
