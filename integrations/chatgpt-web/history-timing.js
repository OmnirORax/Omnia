// Isolated world. Keep bounded route categories and sizes for this chat.
// Never retain arbitrary URLs, query values, headers or message bodies.
(()=>{
 if(globalThis.__omniumHistoryTiming)return;
 const chatId=()=>/\/c\/([a-z0-9_-]+)\/?$/i.exec(location.pathname)?.[1];
 const initial=chatId();
 const counts=()=>({requests:0,exact:0,query:0,other:0,samples:[],candidate:null});
 const known=new Set(('backend-api api f v1 v2 conversation conversations messages mapping history turns nodes tree data metadata '+
  'stream_status stream-status stream status title settings permissions attachments files share sharing shared sidebar limits state '+
  'canvas tools tasks projects project presence read receipts read_state latest bootstrap summaries summary async active branch branches').split(' '));
 function count(entries,id,out){
  for(const entry of entries){
   if(entry.initiatorType!=='fetch'&&entry.initiatorType!=='xmlhttprequest')continue;
   if(!entry.name.startsWith(location.origin+'/'))continue;
   out.requests++;
   if(!entry.name.includes(id))continue;
   try{
    const url=new URL(entry.name);
    if(url.origin!==location.origin||url.username||url.password||url.hash)continue;
    const parts=url.pathname.split('/').slice(1);
    if(!parts.includes(id))continue;
    if(url.pathname==='/backend-api/conversation/'+id)out[url.search?'query':'exact']++;
    else out.other++;
    const route=parts.slice(0,8).map(p=>p===id?':chat':known.has(p)?p:'*').join('/');
    const size=entry.decodedBodySize||entry.encodedBodySize;
    const label=route+(url.search?'?':'')+' '+(entry.responseStatus||'-')+' '+(size?Math.ceil(size/1024)+'KiB':'size unknown');
    if(out.samples.length<4&&!out.samples.includes(label))out.samples.push(label);
    // Only a previously observed, successful, query-free history resource.
    // Unknown paths, auxiliary actions and parameterized reads stay passive.
    if(!url.search&&entry.responseStatus===200&&
       /^(?:backend-api|api)\/(?:f\/|v[12]\/)?conversations?\/:chat(?:\/(?:mapping|history|messages|turns|tree))?$/.test(route)&&
       parts.length<=8&&parts.filter(p=>p===id).length===1){
     const rank=route.endsWith(':chat')?3:route.endsWith('/mapping')?2:1;
     if(!out.candidate||rank>out.candidate.rank)out.candidate={rank,route};
    }
   }catch{}
  }
 }
 const early=counts();
 let observer,full=false;
 globalThis.__omniumHistoryTiming=()=>{
  const id=chatId();
  if(!id)return;
  const now=counts(),load=id===initial&&observer?early:null;
  count(performance.getEntriesByType('resource'),id,now);
  const format=c=>[c.requests,c.exact,c.query,c.other].join('/');
  const samples=[...new Set([...(load?.samples||[]),...now.samples])].slice(0,4);
  const report='fetch/exact/query/other '+format(now)+' · load '+(load?format(load):'n/a')+(full?' · buffer full':'')+
   (samples.length?' · '+samples.join(' | '):'');
  const candidate=load?.candidate?.rank>(now.candidate?.rank||0)?load.candidate:now.candidate;
  return {report,route:candidate?.route};
 };
 if(!initial||typeof PerformanceObserver==='undefined')return;
 const markFull=()=>{full=true;};
 observer=new PerformanceObserver(list=>count(list.getEntries(),initial,early));
 observer.observe({type:'resource',buffered:true});
 performance.addEventListener('resourcetimingbufferfull',markFull);
 setTimeout(()=>{
  count(observer.takeRecords(),initial,early);
  observer.disconnect();
  performance.removeEventListener('resourcetimingbufferfull',markFull);
 },30000);
})();
