'use strict';
// Show / hide per element card and Hide all / Show all in the data-entry workspace (modules/92-fold-cards.js). jsdom, no server.
// Prototype. Synthetic data only. Not for clinical use.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { pageHtml } = require('./html');

async function page() {
  const dom = new JSDOM(pageHtml(), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { w.fetch = async () => { throw new Error('offline'); }; } });
  await new Promise(r => setTimeout(r, 120));
  return dom.window;
}
const fld = (id, label) => ({ id, label, type: 'text' });
function setup(w) {
  w.eval(`REGISTRY=[{id:'a-set',kind:'custom',title:'Alpha',desc:'',fields:[{id:'a1',label:'Alpha one',type:'text'}]},{id:'b-set',kind:'custom',title:'Beta',desc:'',fields:[{id:'b1',label:'Beta one',type:'text'}]}];
    CASE.applied=[{setId:'a-set',version:1},{setId:'b-set',version:1}];renderForms()`);
}
const bodies = w => [...w.document.querySelectorAll('#forms .cd-body')];
const click = (w, sel) => w.document.querySelector(sel).click();

test('1. each element card has a Hide button; hiding keeps the header and the typed input in the page', async () => {
  const w = await page(); setup(w);
  assert.equal(bodies(w).length, 2);
  const inp = bodies(w)[0].querySelector('input'); inp.value = 'typed';
  click(w, '#forms [data-act="cardToggle"][data-arg="a-set"]');
  assert.equal(bodies(w)[0].hidden, true); assert.equal(bodies(w)[1].hidden, false);
  assert.equal(bodies(w)[0].querySelector('input').value, 'typed');
  const b = w.document.querySelector('[data-act="cardToggle"][data-arg="a-set"]');
  assert.equal(b.textContent, 'Show'); assert.equal(b.getAttribute('aria-expanded'), 'false');
  assert.ok(w.document.getElementById('forms').textContent.includes('Alpha'));
  click(w, '[data-act="cardToggle"][data-arg="a-set"]');
  assert.equal(bodies(w)[0].hidden, false);
});

test('2. Hide all / Show all; the bar shows only when cards are drawn', async () => {
  const w = await page(); setup(w);
  assert.notEqual(w.document.getElementById('formTools').style.display, 'none');
  click(w, '[data-act="cardAllHide"]'); assert.ok(bodies(w).every(b => b.hidden));
  click(w, '[data-act="cardAllShow"]'); assert.ok(bodies(w).every(b => !b.hidden));
  w.eval('CASE.applied=[];renderForms()');
  assert.equal(w.document.getElementById('formTools').style.display, 'none');
});

test('3. hidden state survives a re-draw and is kept per case', async () => {
  const w = await page(); setup(w);
  click(w, '[data-act="cardToggle"][data-arg="b-set"]');
  w.eval('renderForms()');
  assert.equal(bodies(w)[1].hidden, true); assert.equal(bodies(w)[0].hidden, false);
  w.eval("CASE.id='other';renderForms()");
  assert.ok(bodies(w).every(b => !b.hidden));
});

test('4. elements drawn from a pathway layout have the same Hide button and are covered by Hide all', async () => {
  const w = await page();
  w.eval(`Srv.user={username:'doc',role:'x',perms:['cases:write','sets:read']};
    CASE={id:'c1',serverId:7,applied:[{setId:'a-set',srvAs:'101',srvSet:'1',version:1,title:'Alpha',fromPathway:'pw',fromPathwayTitle:'Pw',fromPathwayVersion:1}],values:{},obs:[]};
    PIN.defs['1:1']={id:'a-set',kind:'custom',title:'Alpha',desc:'',fields:[{id:'a1',label:'Alpha one',type:'text'}],version:1};
    PATHWAYS=[{id:'pw',kind:'pathway',title:'Pw',members:[],layout:{entryForm:{sections:[{id:'s1',label:'First',items:[{kind:'element',set:'a-set',fields:['a1']}]}]},contexts:[]},srvPw:{pathwayId:1,version:1,steps:[]}}];
    renderForms()`);
  assert.equal(bodies(w).length, 1);
  click(w, '[data-act="cardAllHide"]');
  assert.equal(bodies(w)[0].hidden, true);
  assert.equal(w.document.querySelector('[data-act="cardToggle"][data-arg="a-set"]').textContent, 'Show');
});
