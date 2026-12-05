// Rows U4.4 and U4.6: guided tours for the EMR, as data. Classic script: one global, EMR_TOURS (tour id -> tour). Needs CCIS_STATUS (modules/81-status-words.js).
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
  // Tour "Review a package" (rows U4.6a and U4.6b). Part 1: import and read the problems to fix first. Part 2: accept the sets, review, two reviewers, publish.
  // These parts of the page are shown only to roles that may use them; the step text says so. Role names follow Appendix A (clinical informatics reviewer).
  const rev1=[
    {id:'import',text:'On the Import tab, choose a shared library package file. This tab is shown only to roles that may import. The file is read and checked before anything is added.',target:'#packageBox',nextWhen:M.manual},
    {id:'problems',text:'Read any Problem to fix first before anything else. Each one says what happened, why it matters and what to do next. The code is kept under Details.',target:'#packageBox',nextWhen:M.manual},
    {id:'items',text:'The Clinical items list shows each item with its label first and its key after. Check that each item is defined by one question set.',target:'#packageBox',nextWhen:M.manual}
  ];
  const rev2=[
    {id:'accept',text:'Accepting adds the sets as drafts. Nothing can be used yet. A pathway waits until the sets it needs are published.',target:'#packageBox',nextWhen:M.manual},
    {id:'review',text:'On the Review tab, a clinical informatics reviewer reads each version and chooses Approve or Reject. A rejection is final: the author writes a new version.',target:'#reviewBox',nextWhen:M.manual},
    {id:'two-reviewers',text:'Two different reviewers must approve a version before it counts as approved. After the first approval the page says a second reviewer is needed.',target:'#reviewBox',nextWhen:M.manual},
    {id:'publish',text:'An admin publishes an approved version. It is then frozen and usable in the library. Pathways that were waiting on it can then be accepted.',target:'#libVers',nextWhen:M.manual}
  ];
  return Object.freeze({
    'reviewer-package':Object.freeze({id:'reviewer-package',title:'Review a package',steps:[...rev1,...rev2]}),
    'clinician-case':Object.freeze({id:'clinician-case',title:'Record a case and read the result',steps:[...part1,...part2]})
  });
})();
