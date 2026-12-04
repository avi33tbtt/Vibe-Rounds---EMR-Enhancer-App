// Row U3.6c1: the plain names shown for the five roles. Display only: the role ids stay as they are in every route, permission and token.
// Pure classic script: one global, EMR_ROLES. An unknown or non-string role is returned as stored (cut at 40 characters), as text only.
// Wording is draft-unreviewed (Appendix A, U2.2). Prototype. Synthetic data only. Not for clinical use.
const EMR_ROLES=(()=>{
  const NAMES=Object.freeze({admin:'Administrator',doctor:'Doctor',nurse:'Nurse',viewer:'Viewer',informatician:'Clinical informatics reviewer'});
  const label=role=>{
    if(typeof role!=='string')return'';
    return Object.prototype.hasOwnProperty.call(NAMES,role)?NAMES[role]:role.slice(0,40);
  };
  return{NAMES,label};
})();
