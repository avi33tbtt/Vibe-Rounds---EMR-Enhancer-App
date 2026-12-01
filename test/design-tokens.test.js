'use strict';
// Row U3.1c: the shared design tokens in the EMR page. One byte copy from Studio, one generated block, EMR's own legacy names point at it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { build, BEGIN, END } = require('../scripts/sync-design-tokens');
const { pageHtml } = require('./html');

const root = path.join(__dirname, '..');
const rd = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const src = JSON.parse(rd('shared', 'DESIGN-TOKENS-SOURCE.json'));
const STUDIO = process.env.STUDIO_PATH;
const style = () => rd('emr-enhancer.html').match(/<style>([\s\S]*?)<\/style>/)[1];

test('1. the copy matches the hash in shared/DESIGN-TOKENS-SOURCE.json', () => {
  assert.equal(src.form, 'design-tokens-source/1');
  assert.equal(sha(path.join(root, 'shared', 'design-tokens.css')), src.files['design-tokens.css'].sha256, 'edited here or the source file is stale');
});

test('2. with STUDIO_PATH set, the copy is byte-equal to the Studio master', { skip: !STUDIO && 'STUDIO_PATH not set' }, () => {
  assert.equal(sha(path.join(root, 'shared', 'design-tokens.css')), sha(path.join(STUDIO, src.files['design-tokens.css'].from)));
});

test('3. the token block in emr-enhancer.html is exactly what the sync script builds (never hand-edited)', () => {
  const html = rd('emr-enhancer.html');
  assert.equal(html, build(html));
  assert.equal(html.split(BEGIN).length, 2);
  assert.equal(html.split(END).length, 2);
});

test('4. the page style is self-contained: no import, url() or external reference, system fonts only', () => {
  const s = style();
  assert.doesNotMatch(s, /@import|url\(|https?:\/\//i);
  assert.match(s, /--vr-font:system-ui/);
});

test('5. every var(--vr-x) the page style uses is defined, and the legacy short names point at the shared ones', () => {
  const s = style();
  const defined = new Set([...s.matchAll(/(--vr-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  for (const m of s.matchAll(/var\((--vr-[a-z0-9-]+)\)/g)) assert.ok(defined.has(m[1]), `${m[1]} is used but not defined`);
  for (const [short, shared] of [['bg', 'bg'], ['fg', 'fg'], ['mu', 'muted'], ['cd', 'surface'], ['bd', 'border'], ['ac', 'accent'], ['r', 'danger'], ['a', 'warn'], ['g', 'ok'], ['side', 'side'], ['chip', 'chip'], ['hover', 'hover']]) {
    assert.ok(s.includes(`--${short}:var(--vr-${shared})`), `--${short} should be --vr-${shared}`);
  }
});

test('6. the banner text, one visible focus ring and reduced motion are in the page; the banner words are unchanged', () => {
  const s = style();
  assert.match(s, /:focus-visible\{outline:3px solid var\(--vr-focus\)/);
  assert.match(s, /prefers-reduced-motion:reduce/);
  assert.match(s, /\.ban\{background:var\(--vr-warn-bg\);color:var\(--vr-warn-fg\)/);
  assert.match(s, /button\.b\{background:var\(--ac\);color:var\(--vr-on-accent\)/);
  assert.match(pageHtml(), /Synthetic data only\. Not for clinical use/);
});
