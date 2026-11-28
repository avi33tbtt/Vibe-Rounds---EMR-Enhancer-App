'use strict';
// Task B5a-2: the context route. One read route that turns ONE case into the CCIS context envelope (contracts/context-envelope.schema.json).
// The envelope is built by the pure `envelope.js`; this file only reads one consistent snapshot of the case, calls it, and audits the export.
// Each export is logged (context_exports, append-only) with the SHA-256 of the exact bytes sent and returned as a downloadable file.
// No parameters are accepted: identity and narrative can never be included, and entered-in-error rows are never exported (the schema fixes it).
const crypto = require('crypto');
const { audit } = require('./audit');
const A = require('./auth');
const PKG = require('./package.json');
const { EnvelopeError } = require('./envelope');
const { loadCaseContext, buildCaseEnvelope, MAX_OBSERVATIONS } = require('./case-context');

function mountContext(app, pool, opts = {}) {
  const now = opts.contextNow || (() => new Date());
  const secret = () => opts.contextSecret ?? process.env.CONTEXT_REF_SECRET ?? '';

  app.get('/api/cases/:id/context', A.requirePerm(pool, 'context:read'), async (req, res) => {
    const extra = Object.keys(req.query);
    if (extra.length) return res.status(400).json({ error: 'unknown_parameter', message: 'This route takes no parameters: ' + extra.slice(0, 5).join(', ') });
    const caseId = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (!caseId) return res.status(404).json({ error: 'not_found' });

    const rows = await loadCaseContext(pool, caseId);
    if (!rows) return res.status(404).json({ error: 'not_found' });

    if (rows.observations.length > MAX_OBSERVATIONS) return res.status(413).json({ error: 'too_large', message: `A context envelope holds at most ${MAX_OBSERVATIONS} observations.` });
    if (String(secret()).length < 32) return res.status(503).json({ error: 'context_not_configured', message: 'Set CONTEXT_REF_SECRET (at least 32 characters) on the server.' });

    let envelope;
    try {
      envelope = buildCaseEnvelope(rows, { caseId, now, producerVersion: PKG.version, secret: secret() });
    } catch (e) {
      if (e instanceof EnvelopeError) return res.status(422).json({ error: 'envelope_unmappable', message: e.message });   // set or field ids only, never patient data
      throw e;
    }
    // The bytes sent are hashed; the export row and the audit row are written in one transaction, before anything is sent.
    const body = JSON.stringify(envelope);
    const sha256 = crypto.createHash('sha256').update(body).digest('hex');
    const w = await pool.connect();
    try {
      await w.query('BEGIN');
      await w.query('INSERT INTO context_exports(case_id, envelope_sha256, envelope_version, observations, exported_by) VALUES ($1,$2,$3,$4,$5)',
        [caseId, sha256, envelope.envelope.version, envelope.observations.length, req.user.id]);
      await audit(w, req, 'context.export', 'case', caseId, { envelopeVersion: envelope.envelope.version, observations: envelope.observations.length, sha256, withheld: envelope['x-emr'].withheld });   // counts and the hash only, never values
      await w.query('COMMIT');
    } catch (e) {
      try { await w.query('ROLLBACK'); } catch (_) { /* ignore */ }
      throw e;
    } finally { w.release(); }
    res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="context-envelope-${envelope.case.ref}.json"` }).send(body);
  });
}

module.exports = { mountContext };
