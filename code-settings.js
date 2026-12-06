'use strict';
// The code mode ("standard" = SNOMED CT + LOINC + RxNorm, or "local") is ONE server setting, so everyone sees the same codes and every export matches.
// Order of precedence: the admin's saved setting (table app_settings), else the CODE_MODE variable, else "standard".
// The browser also gets the fixed catalogue (read only). Nothing here can add, edit or remove a catalogue entry.
const { audit } = require('./audit');
const A = require('./auth');
const CE = require('./clinical-elements');

const MODES = ['standard', 'local'];
const envMode = () => (MODES.includes(process.env.CODE_MODE) ? process.env.CODE_MODE : 'standard');
async function getCodeMode(db) {
  const r = (await db.query(`SELECT value FROM app_settings WHERE key = 'code_mode'`)).rows[0];
  return r && MODES.includes(r.value) ? r.value : envMode();
}
const opts = () => ({ allowUnconfirmed: CE.allowUnconfirmed() });

function mountCodeSettings(app, pool) {
  app.get('/api/code-settings', A.requirePerm(pool, 'codes:read'), async (req, res) => {
    const mode = await getCodeMode(pool);
    res.set('Cache-Control', 'no-store').json({ mode, modes: MODES, allowUnconfirmed: opts().allowUnconfirmed, counts: { drug: CE.list('drug').length, test: CE.list('test').length, allergen: CE.list('allergen').length,
      confirmed: CE.list().filter(e => e.confirmed).length }, elements: CE.publicView(mode, opts()) });
  });
  app.put('/api/code-settings', A.requirePerm(pool, 'codes:write'), async (req, res) => {
    const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const extra = Object.keys(b).filter(k => k !== 'mode');
    if (extra.length) return res.status(400).json({ error: 'unknown_field', message: 'These fields cannot be set: ' + extra.slice(0, 10).join(', '), fields: extra.slice(0, 10) });
    if (!MODES.includes(b.mode)) return res.status(400).json({ error: 'invalid', message: 'mode must be standard or local.' });
    const before = await getCodeMode(pool);
    await pool.query(`INSERT INTO app_settings(key, value, updated_by) VALUES ('code_mode', $1, $2)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`, [b.mode, req.user.id]);
    await audit(pool, req, 'settings.code_mode', 'settings', 'code_mode', { from: before, to: b.mode });
    res.json({ mode: b.mode });
  });
}
module.exports = { mountCodeSettings, getCodeMode, MODES };
