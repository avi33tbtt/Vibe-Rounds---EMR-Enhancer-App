// R0b-1: shared escaper, moved unchanged from the inline script. Classic script: shares the page's global scope.
/* Shared escaper for text AND attribute values (both quote kinds, < and >). */
function escA(x){return String(x??'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
/* A value passed to an inline handler: a JSON string literal, then attribute-escaped. Never splice '${x}' into a handler. */
function jsA(x){return escA(JSON.stringify(String(x??'')))}
/* U1.7c: a concept key is shown label first, key second: "Label (key)". No label, or a label equal to the key: the key alone. DISPLAY ONLY: the key is still what is
   stored, sent and matched. Same rule as CCIS ccis-concept-labels.js (a test compares the two). Text from a file is untrusted: control characters become spaces, long text is cut.
   The result is plain text; every caller still passes it through escA. */
function labelClean(v){
  if(typeof v!=='string')return'';
  const s=v.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trim();
  return s.length>80?s.slice(0,80)+'...':s;
}
function labelFirst(label,key){
  const l=labelClean(label),k=typeof key==='string'?key:'';
  if(l===''||l===k)return k;
  return k===''?l:l+' ('+k+')';
}
