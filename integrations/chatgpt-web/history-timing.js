// Isolated content-script world. Keep counts only, never resource names,
// query values or bodies. Stop observing after the initial page load window.
(()=>{
 const chatId=()=>/\/c\/([a-z0-9_-]+)\/?$/i.exec(location.pathname)?.[1];
 const initial=chatId();
 const counts=()=>({requests:0,exact:0,query:0,other:0});
 function count(entries,id,out){
  for(const entry of entries){
   if(entry.initiatorType!=='fetch'&&entry.initiatorType!=='xmlhttprequest')continue;
   if(!entry.name.startsWith(location.origin+'/'))continue;
   out.requests++;
   if(!entry.name.includes(id))continue;
   try{
    const url=new URL(entry.name);
    if(url.origin!==location.origin)continue;
    if(url.pathname==='/backend-api/conversation/'+id)out[url.search?'query':'exact']++;
    else if(url.pathname.split('/').includes(id))out.other++;
   }catch{}
  }
 }
 const early=counts();
 let observer,full=false;
 globalThis.__omniumHistoryTiming=()=>{
  const id=chatId();
  if(!id)return;
  const now=counts();
  count(performance.getEntriesByType('resource'),id,now);
  const format=c=>[c.requests,c.exact,c.query,c.other].join('/');
  return 'fetch/exact/query/other '+format(now)+' · load '+(id===initial&&observer?format(early):'n/a')+(full?' · buffer full':'');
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
