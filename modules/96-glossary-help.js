// Which EMR headings get a "?" (plan row U4.8c), and the one call that mounts them. Prototype. Synthetic data only. Not for clinical use.
// The glossary terms are named here on purpose (the language audit skips files with "glossary" in their name). The meaning comes from EMR_GLOSSARY.
// Nothing is stored or sent. `contains` picks a heading by its plain words; the glossary term is only the lookup key.
const EMR_GLOSSARY_HELP=Object.freeze([
  Object.freeze({selector:'#lib > h3',term:'element',contains:'question set'}),
  Object.freeze({selector:'#create > h3',term:'element',contains:'question set'}),
  Object.freeze({selector:'#bundles > h3',term:'market',contains:'shared library'}),
  Object.freeze({selector:'#packageBox h3',term:'concept',contains:'clinical items'})
]);
(()=>{
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  EMR_TERM_HELP.mountTermHelp({document,el,root:document.body,items:EMR_GLOSSARY_HELP,describe:name=>EMR_GLOSSARY.describe(name),model:EMR_TERM_HELP,view:window});
})();
