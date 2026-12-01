'use strict';
// Row U1.5c (Studio INTEGRATION_UX_PLAN): "Before you run". One read route that says, in plain words, what the CCIS compatibility check finds about ONE case.
// SYNTHETIC DATA ONLY. Prototype, not for clinical use.
// The sentences are made by CCIS itself (scripts/studio-ccis-compat.js asks `ccis-cli.js compat --json`), so this app holds no copy of the wording.
// OFF unless the server is told where CCIS and the Studio bundle are (CCIS_PATH, CCIS_BUNDLE_FILE); then it answers 503 with one sentence.
// It builds the envelope from the same rows as GET /api/cases/:id/context but does NOT log an export (nothing is handed out, so no run record can name it).
// The envelope goes to a temporary folder that is removed afterwards. The route takes no parameters and returns sentences only, never an envelope, a value or a path.
// Audited with counts only. The CCIS command line runs with no shell, no network and PATH only (see studio-ccis-compat.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { audit } = require('./audit');
const A = require('./auth');
const PKG = require('./package.json');
const { EnvelopeError } = require('./envelope');
const { loadCaseContext, buildCaseEnvelope, MAX_OBSERVATIONS } = require('./case-context');
const { compatStudioCcis } = require('./scripts/studio-ccis-compat');

const MAX_RUNNING = 2;          // child processes at once; more is refused with 429
const MAX_SENTENCES = 40, MAX_SENTENCE_LEN = 400;

function mountCcisCompat(app, pool, opts = {}) {
  const now = opts.contextNow || (() => new Date());
  const secret = () => opts.contextSecret ?? process.env.CONTEXT_REF_SECRET ?? '';
  const cfg = () => ({
    ccisPath: opts.ccisPath ?? process.env.CCIS_PATH ?? '',
    bundleFile: opts.ccisBundleFile ?? process.env.CCIS_BUNDLE_FILE ?? '',
    market: opts.ccisMarket ?? process.env.CCIS_MARKET ?? 'market-ecosystem',
    pathway: opts.ccisPathway ?? process.env.CCIS_PATHWAY ?? 'dm-ckd',
  });
  let running = 0;

  app.get('/api/cases/:id/ccis-compat', A.requirePerm(pool, 'context:read'), async (req, res) => {
    const extra = Object.keys(req.query);
    if (extra.length) return res.status(400).json({ error: 'unknown_parameter', message: 'This route takes no parameters: ' + extra.slice(0, 5).join(', ') });
    const caseId = /^\d{1,9}$/.test(String(req.params.id)) && +req.params.id >= 1 ? +req.params.id : null;
    if (!caseId) return res.status(404).json({ error: 'not_found' });

    if (!(await pool.query('SELECT 1 FROM clinical_cases WHERE id = $1', [caseId])).rows.length) return res.status(404).json({ error: 'not_found' });   // before the settings, like the context route
    const c = cfg();
    if (!c.ccisPath || !c.bundleFile) {
      return res.status(503).json({ error: 'ccis_not_configured', message: 'The pre-run check is off: set CCIS_PATH (the CCIS folder) and CCIS_BUNDLE_FILE (the Studio package file) on the server.' });
    }
    if (String(secret()).length < 32) return res.status(503).json({ error: 'context_not_configured', message: 'Set CONTEXT_REF_SECRET (at least 32 characters) on the server.' });

    const rows = await loadCaseContext(pool, caseId);
    if (!rows) return res.status(404).json({ error: 'not_found' });
    if (rows.observations.length > MAX_OBSERVATIONS) return res.status(413).json({ error: 'too_large', message: `A context envelope holds at most ${MAX_OBSERVATIONS} observations.` });
    let envelope;
    try { envelope = buildCaseEnvelope(rows, { caseId, now, producerVersion: PKG.version, secret: secret() }); }
    catch (e) {
      if (e instanceof EnvelopeError) return res.status(422).json({ error: 'envelope_unmappable', message: e.message });   // set or field ids only
      throw e;
    }
    if (running >= MAX_RUNNING) return res.status(429).json({ error: 'busy', message: 'Another check is running. Try again in a moment.' });

    running++;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emr-compat-'));
    try {
      const envelopeFile = path.join(dir, 'case.envelope.json');
      fs.writeFileSync(envelopeFile, JSON.stringify(envelope), { mode: 0o600 });
      let r;
      try { r = await compatStudioCcis({ envelopeFile, bundleFile: c.bundleFile, ccisPath: c.ccisPath, outDir: dir, market: c.market, pathway: c.pathway }); }
      catch (e) {
        const msg = String(e && e.message || '');
        if (/^G3C1-/.test(msg)) return res.status(422).json({ error: 'envelope_unmappable', message: 'This case uses an element or pathway that is not in the configured Studio package (' + msg.slice(0, 120) + ').' });
        await audit(pool, req, 'ccis.compat.failed', 'case', caseId, {});
        // Only the exit code or the timeout is passed on: the script's message also carries one line of the command's own error output, which could name a path.
        const why = (/^CCIS CLI failed \((timed out after \d+ ms|exit \d+)/.exec(msg) || [])[1];
        return res.status(502).json({ error: 'ccis_failed', message: 'The CCIS check could not run' + (why ? ' (' + why + ').' : '.') + ' Ask whoever runs this server to check the CCIS setting.' });
      }
      const sentences = r.sentences.slice(0, MAX_SENTENCES).map(s => String(s).slice(0, MAX_SENTENCE_LEN));
      await audit(pool, req, 'ccis.compat', 'case', caseId, { sentences: sentences.length, observations: envelope.observations.length, pathway: c.pathway });   // counts only
      res.set('Cache-Control', 'no-store').json({ sentences, pathway: c.pathway });
    } finally {
      running--;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

module.exports = { mountCcisCompat };
