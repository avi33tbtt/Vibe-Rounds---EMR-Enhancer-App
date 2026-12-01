// D22: the rule prompts panel. Shows the logged data-quality prompts of the open case and lets a clinician run the rules or dismiss one prompt with a reason.
// Nothing is kept in the browser and nothing here edits a rule, a pack or a pin. Every server string goes through escA; ids go through Number().
const RULES={caseId:null,ok:false,fires:[]};
async function rulesLoad(c){
  RULES.caseId=c.serverId||null;RULES.fires=[];RULES.ok=false;
  if(!c.serverId||!srvCan('context:read'))return;
  const r=await api('GET','/api/cases/'+c.serverId+'/rule-fires');
  if(RULES.caseId!==c.serverId)return;   // another case was opened meanwhile
  if(r.status===200){RULES.fires=r.body.ruleFires;RULES.ok=true}else toast(apiMsg(r));
}
const rulesTime=t=>String(t||'').slice(0,16).replace('T',' ');
function rulesBlock(f,arch){
  const refs=Array.isArray(f.recordRefs)&&f.recordRefs.length?f.recordRefs.map(escA).join(', '):'none',d=f.dismissed;
  const state=d?`<div class="mu">Dismissed by ${escA(d.by)} at ${escA(rulesTime(d.at))}: ${escA(d.reason)}</div>`
    :arch?'':`<div class="flex" style="margin-top:4px"><input id="rule_reason_${Number(f.id)}" maxlength="1000" placeholder="Reason for dismissing" aria-label="Reason for dismissing" style="flex:1"><button class="b sm sec" data-act="rulesDismiss" data-arg="${Number(f.id)}">Dismiss</button></div>`;
  return`<div class="cd"><div><b>${escA(f.ruleId)}</b> · pack v${escA(f.packVersion)} · fingerprint ${escA(String(f.packChecksum).replace('sha256:','').slice(0,12))}</div>
    <div class="mu">Records read: ${refs} · logged ${escA(rulesTime(f.firedAt))} by ${escA(f.firedBy)}</div>${state}</div>`;
}
function renderRules(){
  const box=$('rulesBox');if(!box)return;
  const on=srvMode()&&!!CASE.serverId&&srvCan('context:read');box.style.display=on?'':'none';
  if(!on)return;
  if(RULES.caseId!==CASE.serverId){rulesLoad(CASE).then(renderRules);return}   // loaded once per opened case
  const arch=CASE.status==='archived';
  $('rules_run').style.display=arch?'none':'';
  $('rulesList').innerHTML=RULES.fires.map(f=>rulesBlock(f,arch)).join('')
    ||`<div class="mu" style="margin-top:6px">${RULES.ok?'No rule prompt has been logged for this case.':'The rule prompts of this case could not be loaded.'}</div>`;
}
async function rulesRun(){
  const c=CASE;if(!c.serverId||!srvCan('context:read'))return;
  const r=await api('POST','/api/cases/'+c.serverId+'/rule-run');
  if(r.status!==200){$('rules_info').textContent=apiMsg(r);return}
  const n=r.body.ran.reduce((a,x)=>a+x.prompts.length,0);
  await rulesLoad(c);renderRules();
  $('rules_info').textContent='Ran '+r.body.ran.length+' set(s) of record checks; '+n+' prompt(s) found.';
}
async function rulesDismiss(id){
  const i=$('rule_reason_'+id),reason=i?i.value.trim():'';
  if(!reason){toast('Write a reason first');return}
  const r=await api('POST','/api/rule-fires/'+id+'/dismiss',{reason});
  if(r.status!==200){toast(apiMsg(r));return}
  await rulesLoad(CASE);renderRules();toast('Dismissed');
}
