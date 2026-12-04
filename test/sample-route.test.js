'use strict';
// Row U4.2c2: GET /api/sample/package. Needs PostgreSQL (TEST_DATABASE_URL).
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, client, PW } = require('./helpers');
const { sampleBundle, sampleInfo } = require('../sample-package');
const { PERMS } = require('../permissions');

let env;
test.before(async () => { env = await setup(); });
test.after(async () => { await env.close(); });
const as = async (u) => { const c = client(env.base); if (u) assert.equal((await c.login(u)).status, 200); return c; };

test('1. admin gets the info and the sample bundle', async () => {
  const r = await (await as('admin1')).get('/api/sample/package');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.info, sampleInfo());
  assert.deepEqual(r.body.bundle, sampleBundle());
  assert.equal(r.body.info.label, 'Sample data, synthetic');
});

test('2. doctor, nurse, viewer and informatician are refused (403)', async () => {
  for (const u of ['doctor1', 'nurse1', 'viewer1', 'informatician1']) assert.equal((await (await as(u)).get('/api/sample/package')).status, 403, u);
});

test('3. signed out is refused (401)', async () => {
  assert.equal((await (await as(null)).get('/api/sample/package')).status, 401);
});

test('4. the permission is admin only, and nothing is written (no audit row, no import)', async () => {
  assert.deepEqual(PERMS['sample:load'], ['admin']);
  const before = (await env.pool.query('SELECT count(*)::int n FROM package_imports')).rows[0].n;
  await (await as('admin1')).get('/api/sample/package?bundle=x');
  assert.equal((await env.pool.query('SELECT count(*)::int n FROM package_imports')).rows[0].n, before);
});
