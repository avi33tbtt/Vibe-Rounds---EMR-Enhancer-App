'use strict';
// Row U3.9a: the layout rules for tablet and phone widths are on the page, screen only. jsdom does no layout, so widths were measured in a real browser by hand.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'emr-enhancer.html'), 'utf8');
const at = html.indexOf('/* Row U3.9a');
const block = html.slice(at, html.indexOf('</style>', at));

test('the narrow-screen block stacks the side panel, scrolls tabs and keeps tables in their box', () => {
  assert.ok(at > 0);
  assert.match(block, /@media screen and \(max-width:48rem\)/);
  assert.match(block, /\.layout\{flex-direction:column/);
  assert.match(block, /header nav\{[^}]*overflow-x:auto/);
  assert.match(block, /\.main table\{[^}]*overflow-x:auto/);
  assert.doesNotMatch(block, /display:none/, 'layout only: nothing is hidden');
});
