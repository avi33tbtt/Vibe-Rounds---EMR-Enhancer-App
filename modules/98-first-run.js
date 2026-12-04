// Row U3.3c1: what the first-run card says on an empty screen. Pure: booleans and a screen name in, plain text and an action name out.
// Classic script: one global, EMR_FIRST_RUN. It never receives case or patient data, so no clinical text can reach it, and it draws nothing (rows c2 to c4 do).
// Actions named here already exist in modules/90-wire.js (newCase, goPatients, ptToggleForm). Anything that is not exactly true counts as false.
// Wording is draft-unreviewed. Prototype. Synthetic data only. Not for clinical use.
const EMR_FIRST_RUN=(()=>{
  const SCREENS=['cases','case','patients'];
  const T={
    local:'No case is open. Start a new case to look around; it stays on this device.',
    signedOut:'Sign in to open a case. Cases belong to registered patients.',
    canOpen:'Cases belong to registered patients. Open a case from the Patients tab.',
    cannot:'Your role cannot open cases.',
    register:'There are no patients yet. Register a patient to open the first case.',
    sample:'Admins: the Import tab has a Load the sample (synthetic) button for learning. It adds draft sets only.'
  };
  function model(o){
    o=o||{};
    const server=o.server===true,signedIn=o.signedIn===true,canWrite=o.canWriteCases===true,sampleOk=o.canLoadSample===true;
    const none={show:false,sentence:'',primary:null,note:null};
    if(!SCREENS.includes(o.screen))return none;
    if(!server){return o.screen==='patients'?none:{show:true,sentence:T.local,primary:{label:'New case',act:'newCase'},note:null}}
    if(!signedIn)return{show:true,sentence:T.signedOut,primary:{label:'Sign in to open a case',act:'goPatients'},note:null};
    const note=sampleOk?T.sample:null;
    if(o.screen==='patients')return{show:true,sentence:T.register,primary:canWrite?{label:'Register a patient',act:'ptToggleForm'}:null,note};
    if(!canWrite)return{show:true,sentence:T.cannot,primary:null,note};
    return{show:true,sentence:T.canOpen,primary:{label:'Open a case from Patients',act:'goPatients'},note};
  }
  return{model};
})();
