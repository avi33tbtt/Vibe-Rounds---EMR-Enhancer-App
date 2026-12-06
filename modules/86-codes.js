// Fixed code catalogue and the server-wide code mode, on the page. READ ONLY: the browser can show the catalogue and (admin only) switch the mode;
// it cannot add, edit or remove a catalogue entry. Top-level code only declares; nothing runs at load.
const CAT={mode:'standard',els:[],loaded:false,allowUnconfirmed:false};
const CAT_SYS={'http://www.nlm.nih.gov/research/umls/rxnorm':'RxNorm','http://loinc.org':'LOINC','http://snomed.info/sct':'SNOMED CT'};
const catReset=()=>{CAT.els=[];CAT.loaded=false};
async function catLoad(){   // one request after sign-in; without codes:read the page simply has no catalogue
  if(!srvCan('codes:read'))return catReset();
  const r=await api('GET','/api/code-settings');
  if(r.status!==200||!srvCan('codes:read'))return catReset();
  CAT.mode=r.body.mode==='local'?'local':'standard';CAT.els=r.body.elements||[];CAT.allowUnconfirmed=!!r.body.allowUnconfirmed;CAT.loaded=true;
  CFG.codeMode=CAT.mode;   // the server's mode wins over anything remembered in this browser
}
const catOf=kind=>CAT.els.filter(e=>e.kind===kind);
const catGet=(key,kind)=>CAT.els.find(e=>e.key===key&&e.kind===kind)||null;
// The options of a "fixed list" picker (kind: drug, test or allergen). Names only; the code is shown after the pick, in the active mode.
function catOptions(kind,sel){
  return catOf(kind).map(e=>`<option value="${escA(e.key)}"${e.key===sel?' selected':''}>${escA(e.display)} (${escA(catCode(e))})</option>`).join('');
}
// The code of a catalogue entry in the active mode: "RxNorm 161", or the local code (also while the standard code is not yet confirmed).
function catCode(e){
  if(CAT.mode==='local'||!e.standard)return e.localCode;
  return (CAT_SYS[e.standard.system]||'code')+' '+e.standard.code;
}
// The words shown beside a saved row's name. A row has a catalogue key, or a user local code, or no code at all.
function catRowCode(row,kind){
  const e=row&&row.element_key?catGet(row.element_key,kind):null;
  if(e){
    if(CAT.mode==='standard'&&!e.standard)return 'local code '+e.localCode+' (standard code not confirmed yet)';
    return (CAT.mode==='local'?'local code ':'')+catCode(e);
  }
  if(row&&row.element_key)return 'catalogue code '+row.element_key;
  if(row&&row.local_code)return 'local code '+row.local_code+' (user-assigned)';
  return 'no code';
}
// Shared by the three forms: a "fixed list" picker plus an optional local code for a free-text entry.
function catPicker(id,kind,sel,label){
  if(!CAT.loaded||!catOf(kind).length)return '';
  return `<select id="${id}" aria-label="${escA(label)}" style="flex:1"><option value="">or pick from the fixed list</option>${catOptions(kind,sel)}</select>`;
}
const catCodeBox=(id,val)=>`<input id="${id}" placeholder="local code for free text (optional)" maxlength="56" value="${escA(val||'')}" aria-label="Local code for free text (optional)" style="flex:1">`;
