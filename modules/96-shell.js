// Row U3.2c: the EMR settings for the shared page shell, and the view that draws it. Classic script: shares the page's global scope.
// Needs EMR_SHELL_MODEL (modules/95-shell-model.js, generated). The banner is not drawn here; it stays in the page.
// The EMR keeps its tabs: each step is a link that presses the real tab button, so tab ids, data-t values and tab code are untouched.
// Text comes from the settings below and is put on the page with textContent only.
// Prototype. Synthetic data only. Not for clinical use. Wording is a draft until a clinician reviews it.
const EMR_SHELL={
  appName:'EMR Enhancer',
  steps:[
    {id:'patients',label:'Patients'},
    {id:'case',label:'Case'},
    {id:'cases',label:'Saved cases'},
    {id:'lib',label:'Library'},
  ],
  help:{
    title:'Help',
    lines:[
      'Pick a patient, open the case, then read what the checks say. The tabs below stay as they are.',
      'This is a prototype with synthetic data only. Nothing here is for clinical use.',
      'Start here, the first item in the top menu, has a short guided tour for each kind of user.',
    ],
    target:null,
  },
};
function mountShell(stepsRoot,helpRoot,config){
  config=config||EMR_SHELL;
  const first=EMR_SHELL_MODEL.shellModel(config);
  if(!first.ok){(stepsRoot||helpRoot).textContent=first.sentence;return{ok:false,sentence:first.sentence}}
  const tabButton=id=>document.querySelector('nav button[data-t="'+id+'"]');
  const draw=currentId=>{
    const m=EMR_SHELL_MODEL.shellModel(config,currentId);
    const list=document.createElement('ul');
    for(const s of m.steps){
      const a=document.createElement('a');
      a.setAttribute('href',s.href); // a fixed "#id" checked by the shell model
      const no=document.createElement('span');no.className='vr-step-no';no.textContent=String(s.number);
      a.append(no,document.createTextNode(' '+s.label));
      if(s.current)a.setAttribute('aria-current','step');
      const li=document.createElement('li');li.append(a);list.append(li);
    }
    if(stepsRoot)stepsRoot.replaceChildren(list);   // the steps row was removed from the page (the top menu is the only menu); the row is drawn only when a root is given
    return m;
  };
  let model=draw(),lastTab=null;
  const details=document.createElement('details');details.className='vr-help';
  const summary=document.createElement('summary');summary.textContent=model.help.title;
  const body=document.createElement('div');
  for(const l of model.help.lines){const p=document.createElement('p');p.textContent=l;body.append(p)}
  details.append(summary,body);helpRoot.replaceChildren(details);
  const follow=id=>{const known=EMR_SHELL_MODEL.stepIdFromHash(config,id);if(known!==null&&known!==model.current)model=draw(known)};
  // a click on a step presses the matching tab button (when the tab is there and shown); the tab's own handler does the rest
  if(stepsRoot)stepsRoot.addEventListener('click',e=>{
    const a=e.target&&e.target.closest?e.target.closest('a'):null;if(!a)return;
    e.preventDefault();
    const id=a.getAttribute('href').replace(/^#/,''),b=tabButton(id);
    if(b&&b.style.display!=='none')b.click();
  });
  // any tab click (the steps' or the tabs') moves "where am I"; a tab that is not a step leaves the last step marked
  document.addEventListener('click',e=>{
    const b=e.target&&e.target.closest?e.target.closest('nav button[data-t]'):null;
    if(b){lastTab=b.dataset.t;follow(lastTab)}
  });
  const on=document.querySelector('nav button.on[data-t]');if(on)follow(on.dataset.t);
  return{ok:true,current:()=>model.current};
}
(()=>{
  const s=document.getElementById('vrSteps'),h=document.getElementById('vrHelp');
  if(h)mountShell(s,h);
})();
