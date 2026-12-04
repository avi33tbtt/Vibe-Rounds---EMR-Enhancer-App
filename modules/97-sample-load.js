// Row U4.2c3: stage the built-in sample package and accept what can be accepted, by the EXISTING routes, as the signed-in admin.
// Classic script: one global, EMR_SAMPLE. It makes no request itself: run(api, log) gets the page's api(method, path, body), so it is testable with a fake.
// It never publishes. A set needs two informatician approvals first (server and database rule), and a pathway can only be accepted once its sets are published,
// so a pathway that is not accepted yet is listed as "waiting", not as a failure. Run it again after review and the pathways go through.
// Results hold codes and slugs only (never server text). Prototype. Synthetic data only. Not for clinical use.
const EMR_SAMPLE=(()=>{
  const code=r=>String((r&&r.body&&r.body.error)||(r&&r.status)||'error').slice(0,60);
  const slug=p=>String(p&&p.slug||'').slice(0,80);
  async function run(api,log=()=>{}){
    const out={staged:false,sets:0,pathways:0,waiting:[],skipped:[],failed:null};
    const fail=(step,r)=>{out.failed={step,code:code(r)};return out};
    const got=await api('GET','/api/sample/package');
    if(got.status!==200||!got.body||!got.body.bundle)return fail('read',got);
    let imp,st=await api('POST','/api/import/packages',got.body.bundle);
    if(st.status===201&&st.body.import){imp=st.body.import;out.staged=true;log('staged')}
    else if(st.status===409&&st.body&&st.body.importId){const r=await api('GET','/api/import/packages/'+encodeURIComponent(st.body.importId));if(r.status!==200||!r.body.import)return fail('reread',r);imp=r.body.import}
    else return fail('stage',st);
    const all=Array.isArray(imp.proposals)?imp.proposals:[];
    for(const kind of ['set','pathway']){
      for(const p of all.filter(x=>x.kind===kind)){
        if(!p.ready){out.skipped.push({kind,slug:slug(p),codes:(Array.isArray(p.blockers)?p.blockers:[]).map(b=>String(b&&b.code||'').slice(0,40)).slice(0,5)});continue}
        if(p.status!=='staged'){out[kind==='set'?'sets':'pathways']++;continue}   // accepted earlier
        const r=await api('POST','/api/import/package-proposals/'+encodeURIComponent(p.id)+(kind==='pathway'?'/accept-pathway':'/accept'),{rowVersion:p.row_version});
        if(r.status===200||(r.status===409&&code(r)==='already_imported')){out[kind==='set'?'sets':'pathways']++;log(kind+' '+slug(p));continue}
        if(kind==='pathway'&&r.status===409&&code(r)==='member_not_published'){out.waiting.push(slug(p));continue}
        out.skipped.push({kind,slug:slug(p),codes:[code(r)]});
      }
    }
    return out;
  }
  return{run};
})();
