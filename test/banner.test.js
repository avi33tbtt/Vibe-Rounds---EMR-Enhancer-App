'use strict';
// Row U3.6c3: one-line banner with a closed "Read more". The first sentence is unchanged and visible; the rest sits in a plain details element. No database.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml, pageSource } = require('./html');

const doc = () => new JSDOM(pageHtml()).window.document;
const FIRST = 'Synthetic data, prototype. Not for clinical use.';

test('1. the first sentence is unchanged and visible (outside the details)', () => {
  const ban = doc().querySelector('.ban');
  const clone = ban.cloneNode(true);
  clone.querySelector('details').remove();
  assert.equal(clone.textContent.trim(), FIRST);
  assert.equal(ban.querySelector('b').textContent, 'Synthetic data, prototype.');
});

test('2. the two other sentences are inside a closed details named "Read more"', () => {
  const d = doc().querySelector('.ban details');
  assert.ok(d);
  assert.equal(d.hasAttribute('open'), false);
  assert.equal(d.querySelector('summary').textContent, 'Read more');
  assert.match(d.textContent, /LLM fields and codes are drafts until verified\./);
  assert.match(d.textContent, /FHIR is export-only and omits unverified codes\./);
  assert.equal(d.querySelectorAll('script,a,button,input').length, 0);
});

test('3. the banner is the first element in body, stays sticky, and uses no script', () => {
  const d = doc();
  assert.equal(d.body.firstElementChild.className, 'ban');
  assert.equal(d.querySelectorAll('.ban').length, 1);
  assert.match(pageSource(), /\.ban\{[^}]*position:sticky;top:0/);
  assert.equal(d.querySelector('.ban').innerHTML.includes('onclick'), false);
});
