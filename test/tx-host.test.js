'use strict';
// Chunk V2: one terminology host setting (TX_HOST) for the CSP and the page. No database needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, txBase, txOrigin } = require('../app');

test('txBase: a bare host gets /r4, a path is kept, junk falls back to the default', () => {
  assert.equal(txBase(undefined), 'https://tx.fhir.org/r4');
  assert.equal(txBase('https://tx.fhir.org'), 'https://tx.fhir.org/r4');
  assert.equal(txBase('https://tx.example.org/fhir/'), 'https://tx.example.org/fhir');
  assert.equal(txBase('javascript:alert(1)'), 'https://tx.fhir.org/r4');
  assert.equal(txBase('not a url'), 'https://tx.fhir.org/r4');
  assert.equal(txOrigin('https://tx.example.org/fhir'), 'https://tx.example.org');
});

test('the served page carries the same host in <meta name="tx-host"> as the CSP connect-src', async () => {
  const pool = { query: async () => ({ rows: [] }) };
  for (const [txHost, base, origin] of [[undefined, 'https://tx.fhir.org/r4', 'https://tx.fhir.org'], ['https://tx.example.org/fhir', 'https://tx.example.org/fhir', 'https://tx.example.org']]) {
    const app = createApp(pool, { txHost, quiet: true });
    const srv = await new Promise(r => { const s = app.listen(0, () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/`, { headers: { 'x-emr': '1' } });
      const html = await res.text();
      assert.ok(html.includes(`<meta name="tx-host" content="${base}">`), 'meta tag');
      assert.match(res.headers.get('content-security-policy'), new RegExp(`connect-src 'self' ${origin.replace(/\./g, '\\.')}( https://openrouter\\.ai https://api\\.anthropic\\.com)?(;|$)`));
    } finally { await new Promise(r => srv.close(r)); }
  }
});
