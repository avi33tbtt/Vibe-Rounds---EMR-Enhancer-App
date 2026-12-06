// Show / hide for each element card in the data-entry workspace, plus Hide all / Show all.
// Display only: hidden cards keep their inputs in the page, so nothing typed is lost and nothing is saved or sent differently.
// State is kept in memory per case and survives re-draws of the workspace (renderForms); it resets on page reload.
const CARD_HIDE=new Set();
const cardKey=id=>String(CASE&&CASE.id)+'|'+id;
const cardHidden=id=>CARD_HIDE.has(cardKey(id));
function cardToggleBtn(id){
  const h=cardHidden(id);
  return`<button class="b sec sm" data-act="cardToggle" data-arg="${escA(id)}" aria-expanded="${h?'false':'true'}">${h?'Show':'Hide'}</button>`;
}
const cardBodyOpen=id=>`<div class="cd-body" data-card="${escA(id)}"${cardHidden(id)?' hidden':''}>`;
function cardSync(){   // updates the page in place (no re-draw) so typing in an open card is never disturbed
  document.querySelectorAll('#forms .cd-body').forEach(b=>{b.hidden=cardHidden(b.dataset.card)});
  document.querySelectorAll('#forms [data-act="cardToggle"]').forEach(btn=>{
    const h=cardHidden(btn.getAttribute('data-arg'));
    btn.textContent=h?'Show':'Hide';btn.setAttribute('aria-expanded',h?'false':'true');
  });
}
function cardToggle(id){
  const k=cardKey(id);if(CARD_HIDE.has(k))CARD_HIDE.delete(k);else CARD_HIDE.add(k);
  cardSync();
}
function cardAll(hide){   // every element currently drawn in the workspace
  document.querySelectorAll('#forms .cd-body').forEach(b=>{const k=cardKey(b.dataset.card);if(hide)CARD_HIDE.add(k);else CARD_HIDE.delete(k)});
  cardSync();
}
function cardTools(){   // the Hide all / Show all bar: shown only when at least one element card is drawn
  const t=document.getElementById('formTools');if(!t)return;
  t.style.display=document.querySelector('#forms .cd-body')?'flex':'none';
}
