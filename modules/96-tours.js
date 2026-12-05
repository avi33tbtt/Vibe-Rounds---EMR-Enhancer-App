// Row U4.4: guided tours for the EMR, as data. Classic script: one global, EMR_TOURS (tour id -> tour). Needs CCIS_STATUS (modules/81-status-words.js).
// A tour is data for EMR_TOUR (modules/95-tour.js): { id, title, steps: [{ id, text, target, nextWhen }] }. Nothing here draws or stores anything.
// The tour describes the screen and the steps. It gives no clinical advice. The two status sentences are read from the shared status words, never typed again.
// Steps 5 to 9 point at parts of the case screen that are shown only on a server, to a signed-in role that may use them; the text says so.
// Prototype. Synthetic data only. Not for clinical use. Wording is draft-unreviewed (U2.2, U2.6).
const EMR_TOURS=(()=>{
  const M={manual:{kind:'manual'}};
  const word=id=>{const s=(typeof CCIS_STATUS!=='undefined'?CCIS_STATUS:[]).find(x=>x.id===id);return s?s.label+': '+s.meaning:''};
  // Part 1 (row U4.4a): find a patient, open the case, apply a pathway, enter what you know.
  const part1=[
    {id:'patients',text:'Start on the Patients tab. Pick a registered patient, or register a synthetic one. Cases belong to registered patients.',target:'nav button[data-t="patients"]',nextWhen:{kind:'exists',selector:'nav button.on[data-t="patients"]'}},
    {id:'case',text:'Open a case for that patient. The Case tab shows the case that is open. Everything you record stays in that case.',target:'#encBox',nextWhen:M.manual},
    {id:'pathway',text:'Under Add pathway, choose a pathway. A pathway is the set of things to record for a clinical situation. It guides what to write down. It is not a decision.',target:'#pathwayList',nextWhen:{kind:'exists',selector:'#appliedChips .chip'}},
    {id:'values',text:'Fill in what you know, using the answers each question offers. A blank is never read as normal, so leave a question blank if you do not know.',target:'#forms',nextWhen:M.manual}
  ];
  // Part 2 (row U4.4b): hand the case over, read the plain-words check and the result statuses, import the result, acknowledge.
  const part2=[
    {id:'snapshot',text:'When the case is ready, Download case snapshot makes a copy with no name, ID or free text. The separate CCIS app reads it. This button shows on a server, for roles that may use it.',target:'#ctxBox',nextWhen:M.manual},
    {id:'before',text:'Before you run: Check this case says, in plain words, what the record lacks for the checks. It describes the record. It is not advice.',target:'#ccisPre',nextWhen:M.manual},
    {id:'statuses',text:'Read each result by its status. '+word('needs-data')+' '+word('indeterminate'),target:'#ccisBox',nextWhen:M.manual},
    {id:'import',text:'Import analysis result loads the file the CCIS app made. This page only shows a result. It never changes a result and never changes the record.',target:'#ccis_imp',nextWhen:M.manual},
    {id:'acknowledge',text:'Acknowledge says you have seen a result. It is not an approval of the result. The answers and notes in the case stay as they were.',target:'#ccisList',nextWhen:M.manual}
  ];
  return Object.freeze({
    'clinician-case':Object.freeze({id:'clinician-case',title:'Record a case and read the result',steps:[...part1,...part2]})
  });
})();
