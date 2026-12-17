'use strict';
// Task R7c: run-record retention (docs/RETENTION.md). Nothing is deleted.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const DECISION = ['status', 'row_version', 'rejected_by', 'rejected_at', 'reject_reason', 'accepted_by', 'accepted_at', 'accepted_ref'];
// table -> columns emr_app may UPDATE
const TABLES = {
  ccis_runs: [], ccis_run_acks: [], package_imports: [], package_proposals: DECISION, rule_pack_imports: [],
  rule_pack_proposals: DECISION, rule_packs: [], rule_pack_pins: [], rule_pack_pin_reviews: [], rule_fires: [], rule_dismissals: [],
};

let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.close(); });
const q = async (sql, args) => (await env.pool.query(sql, args)).rows;

test('emr_app can delete only sessions, and can truncate nothing', async () => {
  const rows = await q(`SELECT tablename AS t, has_table_privilege('emr_app', 'public.' || tablename, 'DELETE') AS d,
                               has_table_privilege('emr_app', 'public.' || tablename, 'TRUNCATE') AS tr FROM pg_tables WHERE schemaname = 'public'`);
  assert.deepEqual(rows.filter(r => r.d).map(r => r.t), ['sessions']);
  assert.deepEqual(rows.filter(r => r.tr).map(r => r.t), []);
});

test('covered tables: only decision columns can be updated', async () => {
  for (const [t, allowed] of Object.entries(TABLES)) {
    const cols = await q(`SELECT column_name AS c FROM information_schema.columns
                          WHERE table_schema = 'public' AND table_name = $1 AND has_column_privilege('emr_app', 'public.' || $1, column_name, 'UPDATE')`, [t]);
    assert.deepEqual(cols.map(r => r.c).sort(), [...allowed].sort(), t);
  }
});

test('covered tables: triggers guard DELETE and TRUNCATE, for the owner too', async () => {
  for (const t of Object.keys(TABLES)) {
    // tgtype bits: 8 = DELETE, 32 = TRUNCATE
    const [r] = await q(`SELECT coalesce(bool_or(tgtype & 8 <> 0), false) AS del, coalesce(bool_or(tgtype & 32 <> 0), false) AS trunc
                         FROM pg_trigger WHERE tgrelid = $1::regclass AND NOT tgisinternal AND tgenabled <> 'D'`, ['public.' + t]);
    assert.deepEqual(r, { del: true, trunc: true }, t);
  }
});

test('no delete route, and the only SQL delete is for sessions', () => {
  for (const dir of ['.', 'modules']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter(n => n.endsWith('.js'))) {
      const src = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
      assert.doesNotMatch(src, /\b(app|router)\.delete\s*\(/, f);
      for (const m of src.matchAll(/\b(?:DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\s+([a-z_]+)/g)) assert.equal(m[1], 'sessions', f);
    }
  }
});

test('the retention rule names every covered table', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'RETENTION.md'), 'utf8');
  for (const t of Object.keys(TABLES)) assert.ok(doc.includes('`' + t + '`'), t);
});
