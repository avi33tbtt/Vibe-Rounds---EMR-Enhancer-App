// Row U4.1c: the "Start here" cards in the EMR. Classic script: one global, EMR_START_HERE (the three cards as data) and the view that draws them.
// Needs EMR_START_HERE_MODEL (modules/95-start-here-model.js, generated), EMR_TOUR (95-tour.js) and EMR_TOURS (96-tours.js).
// The EMR keeps its tabs: a card link presses the real tab button, so tab ids and tab code are untouched. A link is only ever "#id" from the model.
// Text reaches the page only through textContent. Nothing is stored (D-U3). Card text says who the card is for and where to go; it gives no clinical advice.
// Prototype. Synthetic data only. Not for clinical use. Wording is draft-unreviewed (U2.2, U2.6).
const EMR_START_HERE=Object.freeze({cards:[
  {id:'clinician',title:'I record and read cases',summary:'Pick a patient, open a case, apply a pathway and read what the checks say about the record.',section:'patients',tour:'clinician-case'},
  {id:'builder',title:'I build pathways and rules',summary:'Pathways and record checks are written in the Studio. Here you can look at what the library holds.',section:'lib',tour:'builder-pathway'},
  {id:'reviewer',title:'I review and publish',summary:'Look at a package sent for review. Two reviewers must approve a set before anyone can use it.',section:'review',tour:'reviewer-package'}
]});
function mountStartHere(root,config,ready,onTour){
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  const m=EMR_START_HERE_MODEL.startCards(config,ready);
  if(!m.ok){root.replaceChildren(el('p',m.sentence,'mu'));return{ok:false,sentence:m.sentence}}
  const details=el('details',undefined,'start-here');details.setAttribute('open','');   // it lives in its own top-menu tab now, so it is shown open there
  details.append(el('summary','Start here'));
  const grid=el('div',undefined,'start-here-cards');
  for(const c of m.cards){
    const card=el('div',undefined,'cd');card.dataset.card=c.id;
    card.append(el('b',c.title),el('p',c.summary,'mu'));
    const row=el('div',undefined,'flex'),note=el('p','','mu');
    if(c.href!==null){const a=el('a','Go to this part');a.setAttribute('href',c.href);row.append(a)}
    if(c.tour!==null&&c.tour.ready){
      const b=el('button','Start the tour','b sm');b.setAttribute('type','button');
      b.addEventListener('click',()=>{if(typeof onTour==='function')onTour(c.tour.id)});row.append(b);
    }else if(c.tour!==null)row.append(el('span','The tour is not ready yet.','mu'));
    card.append(row,note);grid.append(card);
  }
  // a link presses the real tab button; a tab that is not shown (it needs a role) gets one plain sentence instead
  grid.addEventListener('click',e=>{
    const a=e.target&&e.target.closest?e.target.closest('a'):null;if(!a)return;
    e.preventDefault();
    const id=a.getAttribute('href').replace(/^#/,''),b=document.querySelector('nav button[data-t="'+id+'"]'),note=a.closest('.cd').querySelector('p:last-child');
    if(b&&b.style.display!=='none'){note.textContent='';b.click()}else note.textContent='This part is shown only to people with the right role.';
  });
  details.append(grid);root.replaceChildren(details);
  return{ok:true};
}
(()=>{
  const root=document.getElementById('vrStart');if(!root)return;
  let panel=null;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  const start=id=>{
    if(typeof id!=='string'||!Object.hasOwn(EMR_TOURS,id))return;
    panel=panel||EMR_TOUR.mountTour({document,el,model:EMR_TOUR,view:window});
    panel.start(EMR_TOURS[id]);
  };
  mountStartHere(root,EMR_START_HERE,Object.keys(EMR_TOURS),start);
})();
