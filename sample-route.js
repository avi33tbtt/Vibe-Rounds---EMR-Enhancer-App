'use strict';
// Row U4.2c2: GET /api/sample/package, the built-in synthetic sample package. Read only, admin only.
// The route reads no body and no query, so a caller can never send its own bundle through it. Staging it is the existing
// POST /api/import/packages (import:write); this route only hands the bundle to the page. Prototype. Synthetic data only. Not for clinical use.
const A = require('./auth');
const { sampleBundle, sampleInfo } = require('./sample-package');

function mountSample(app, pool) {
  app.get('/api/sample/package', A.requirePerm(pool, 'sample:load'), (_req, res) => {
    res.json({ info: sampleInfo(), bundle: sampleBundle() });
  });
}
module.exports = { mountSample };
