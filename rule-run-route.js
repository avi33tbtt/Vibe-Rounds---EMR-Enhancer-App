'use strict';
// Task D20b: POST /api/cases/:id/rule-run. Read only: approved rule pack pins of the pathways applied to the case run through the pure runner (rule-run.js).
// Data-quality class only, every parameter disabled (ED-6, ED-118). Returns rule ids, versions and record refs, never a value. Writes the audit row and one rule_fires row per prompt (ED-123, D21).
// Prototype. Synthetic data only. Not for clinical use.
const crypto = require('crypto');
const { audit } = require('./audit');
const A = require('./auth');
const PKG = require('./package.json');
const { EnvelopeError } = require('./envelope');
const { loadCaseContext, buildCaseEnvelope, MAX_OBSERVATIONS } = require('./case-context');
const { runRulePacks } = require('./rule-run');

const seg = s => { let v = String(s).toLowerCase().replace(/_/g, '-'); if (!/^[a-z0-9-]+$/.test(v) || /^-|-$/.test(v)) return null; return /^[a-z]/.test(v) ? v : 'n-' + v; };

// concept id (set slug + '.' + field id, as envelope.js writes it) to the field's plain concept key
function conceptMap(sets) {
  const map = {};
  for (const s of sets) for (const f of Array.isArray((s.definition_json || {}).fields) ? s.definition_json.fields : []) {
    const a = seg(s.slug), b = f && seg(f.id);
    if (a && b && typeof f.concept === 'string') map[a + '.' + b] = f.concept;
  }
  return map;
}

function mountRuleRun(app, pool, opts = {}) {
  const now = opts.contextNow || (() => new Date());
  const secret = () => opts.contextSecret ?? process.env.CONTEXT_REF_SECRET ?? '';

  app.post('/api/cases/:id/rule-run', A.requirePerm(pool, 'context:read'), async (req, res) => {
    const extra = Object.keys(req.query).concat(Object.keys(req.body || {}));
    if (extra.length) return res.status(400).json({ error: 'unknown_parameter', message: 'This route takes no parameters: ' + extra.slice(0, 5).join(', ') });
    const caseId = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (!caseId) return res.status(404).json({ error: 'not_found' });
    const rows = await loadCaseContext(pool, caseId);
    if (!rows) return res.status(404).json({ error: 'not_found' });
    if (rows.observations.length > MAX_OBSERVATIONS) return res.status(413).json({ error: 'too_large', message: `A context envelope holds at most ${MAX_OBSERVATIONS} observations.` });
    if (String(secret()).length < 32) return res.status(503).json({ error: 'context_not_configured', message: 'Set CONTEXT_REF_SECRET (at least 32 characters) on the server.' });
    const at = now();
    let envelope;
    try { envelope = buildCaseEnvelope(rows, { caseId, now: () => at, producerVersion: PKG.version, secret: secret() }); }
    catch (e) { if (e instanceof EnvelopeError) return res.status(422).json({ error: 'envelope_unmappable', message: e.message }); throw e; }
    // approved pins only: a pin with no review, or a reject, is never run
    const packs = (await pool.query(`SELECT DISTINCT rp.id, rp.slug, rp.source_version, rp.source_checksum, rp.pack
        FROM case_applied_pathways ap JOIN rule_pack_pins pin ON pin.pathway_version_id = ap.pathway_version_id
        JOIN rule_pack_pin_reviews rv ON rv.pin_id = pin.id AND rv.decision = 'approve' JOIN rule_packs rp ON rp.id = pin.rule_pack_id
       WHERE ap.case_id = $1 AND rp.class = 'data-quality' ORDER BY rp.id`, [caseId])).rows;
    const { results } = await runRulePacks({ envelope, conceptByConceptId: conceptMap(rows.sets), asOf: at.toISOString(),
      packs: packs.map(p => ({ id: String(p.id), pack: p.pack, checksum: p.source_checksum })) });
    const meta = new Map(packs.map(p => [String(p.id), p]));
    const ran = results.map(r => ({ packId: Number(r.packId), slug: meta.get(r.packId).slug, version: meta.get(r.packId).source_version, ok: r.ok, prompts: r.prompts, notEvaluated: r.notEvaluated, refusal: r.refusal }));
    const envelopeSha256 = crypto.createHash('sha256').update(JSON.stringify(envelope)).digest('hex');
    const w = await pool.connect();   // D21: one rule_fires row per prompt and the audit row, in one transaction (ED-124)
    try {
      await w.query('BEGIN');
      for (const r of ran) for (const p of r.prompts) await w.query('INSERT INTO rule_fires(case_id, rule_pack_id, rule_id, pack_version, pack_checksum, record_refs, run_sha256, fired_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [caseId, r.packId, p.ruleId, p.packVersion, p.packChecksum, JSON.stringify(p.recordRefs || []), envelopeSha256, req.user.id]);
      await audit(w, req, 'rule.run', 'case', caseId, { packs: ran.length, prompts: ran.reduce((n, r) => n + r.prompts.length, 0), notEvaluated: ran.reduce((n, r) => n + r.notEvaluated.length, 0), envelopeSha256 });
      await w.query('COMMIT');
    } catch (e) { try { await w.query('ROLLBACK'); } catch (_) { /* ignore */ } throw e; } finally { w.release(); }
    res.set('Cache-Control', 'no-store').json({ caseId, envelopeSha256, ran });
  });
}

module.exports = { mountRuleRun, conceptMap };
