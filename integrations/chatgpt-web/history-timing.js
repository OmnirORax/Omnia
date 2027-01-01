// Isolated world. Retain bounded, observed history reads for this chat only.
// Query values stay local. Report only bounded, validated field names.
(()=>{
 if(globalThis.__omniumHistoryTiming)return;
 const chatId=()=>/\/c\/([a-z0-9_-]+)\/?$/i.exec(location.pathname)?.[1];
 const initial=chatId();
 const diagnosticKey=key=>typeof key==='string'&&/^[a-z_][a-z0-9_.-]{0,63}$/i.test(key)&&
  !/auth|token|key|secret|sensitive|session|signature|cookie|password|credential|redirect|callback|action|mutation|private|[0-9]{6}|[a-f0-9]{16}/i.test(key);
 const fieldNames=keys=>Array.isArray(keys)?[...new Set(keys.slice(0,16).filter(diagnosticKey))]:[];
 let original,originalState,comparisonReport,nativeKeys=[];
 if(initial&&globalThis.chrome?.runtime?.sendMessage){
  function formatOriginal(value){
   // MAIN-world results are untrusted. Only render fixed labels and bounded counts.
   const number=n=>Number.isSafeInteger(n)&&n>=0&&n<=4194304?n:'?';
   const state=value?.state;
   comparisonReport=undefined;
   original=originalState='unavailable';
   if(!['root','partial','turns','messages','items','nodes','unknown','large','timeout','missed','nonjson','unreadable'].includes(state))return;
   originalState=state;
   original=state==='root'?'root reached':state;
   if(value.bytes!==undefined)original+=' · '+Math.ceil(number(value.bytes)/1024)+'KiB';
   if(value.nodes!==undefined)original+=' · '+number(value.nodes)+' nodes';

   if(value.pages!==undefined)original+=' · pages '+number(value.pages)+' · overlap '+number(value.overlap);
   if(value.count!==undefined)original+=' · '+number(value.count)+' entries';
   if(value.distinct!==undefined)original+=' · contributing pages '+number(value.distinct)+' · last added '+number(value.added);
   if(value.overlapping)original+=' · concurrent '+number(value.overlapping);
   if(value.total!==undefined)original+=' · total '+number(value.total);
   if(value.ids!==undefined){
    original+=' · ids/links/roots/tips/gaps/duplicates '+[value.ids,value.links,value.roots,value.leaves,value.missing,value.duplicates].map(number).join('/');
    if(['ascending','descending','mixed','unknown'].includes(value.order))original+=' · '+value.order;
    if(['selected','single tip','partial','cycle','missing tip','unresolved'].includes(value.branch))original+=' · branch '+value.branch;
    original+=['selected','single tip'].includes(value.branch)?' · root reached ('+number(value.selected)+')':' · all entries';
    original+=' · '+number(value.users)+' prompts · '+number(value.answers)+' replies · '+number(value.readable)+' with text';
    if(value.textUsers!==undefined)original+=' · text prompts/replies '+number(value.textUsers)+'/'+number(value.textAnswers);
    if(value.pairs!==undefined)original+=' · '+number(value.pairs)+' text pairs';
   }
   if(value.more===true)original+=' · more pages';
   else if(value.noPrevious===true)original+=' · no previous page';
   else if(value.bytes!==undefined||value.via==='xhr')original+=' · pagination unknown';
   if(value.previous!==undefined||value.next!==undefined){
    const flag=v=>v===true?'yes':v===false?'no':'?';
    original+=' · previous/next '+flag(value.previous)+'/'+flag(value.next);
    const cursors=[value.startCursor===true?'start':'',value.endCursor===true?'end':''].filter(Boolean);
    original+=' · cursors '+(cursors.join('+')||'none')+' · page link '+
     (['previous','next'].includes(value.relation)?value.relation:'none eligible');
   }
   if(value.forwarded)original+=' · '+(value.stop||value.failedStatus?'attempted ':'followed ')+number(value.forwarded);
   if(['page','browser'].includes(value.transport))original+=' · '+value.transport+' fetch';
   if(typeof value.failedStatus==='string'&&/^HTTP [1-5][0-9]{2}$/.test(value.failedStatus))original+=' · prior '+value.failedStatus;
   const allowed=['cursor','before','after','offset','limit','page','page_size','order','direction','start','end','message_id','node_id','before_id','after_id','start_cursor','end_cursor','next_cursor','previous_cursor','prev_cursor','has_more','has_previous','has_previous_page','has_next_page','hasNextPage','hasPreviousPage','next','previous','next_page','previous_page','last_message_id','first_message_id','first','last','turns','message_limit','turn_limit','before_cursor','after_cursor','messages_before','messages_after','pagination_cursor'];
   if(['waiting','proposed','no earlier timestamp','repeat','no unique match','restricted query','matched'].includes(value.transition)){
    original+=' · older request '+value.transition;
    if(allowed.includes(value.cursorField))original+=' ('+value.cursorField+')';
   }
   nativeKeys=fieldNames(value.nativeKeys);
   const sizes=['num_turns','num_messages','turn_count','message_count','max_turns','max_messages','turns_per_page','messages_per_page','page_size','pageSize','limit','turn_limit','message_limit','last','turns'];
   if(sizes.includes(value.pageSizeField))original+=' · page size via '+value.pageSizeField;
   if(['same URL','missing or ambiguous before','start cursor','end cursor','message ID','other value'].includes(value.comparison)){
    comparisonReport='native 200 vs 404 · '+value.comparison+(value.comparisonExtra===true?' + extra fields':'');
    if(nativeKeys.length)comparisonReport+=' · fields '+nativeKeys.join(',');
    else if(Array.isArray(value.extraFields)){
     const names=sizes.filter(name=>value.extraFields.includes(name));
     if(names.length)comparisonReport+=' · '+names.join(',');
     if(value.unknownFields)comparisonReport+=' · unrecognized '+number(value.unknownFields);
    }
    if(value.learnedAt)comparisonReport+=' · next reads '+number(value.forwarded-value.learnedAt)+' · '+number(value.count)+' entries'+
     (typeof value.stop==='string'&&/^HTTP [1-5][0-9]{2}$/.test(value.stop)?' · '+value.stop:value.oldest===true?' · oldest page':value.more?' · more pages':'');
    original+=' · '+comparisonReport;
   }
   if(!comparisonReport&&['native','initial','partial'].includes(value.settingsSource)&&value.forwarded){
    const status=typeof value.stop==='string'&&/^HTTP [1-5][0-9]{2}$/.test(value.stop)?value.stop:
     value.oldest===true?'oldest page':value.stop?'stopped':value.more?'more pages':'incomplete';
    comparisonReport='settings '+value.settingsSource+' · '+number(value.forwarded)+' attempted · '+number(value.distinct)+' contributing pages · '+number(value.count)+' entries · '+status+
     (['selected','single tip'].includes(value.branch)?' · root reached':' · branch unverified');
   }
   if(value.oldest===true)original+=' · oldest page reported';
   for(const [label,keys] of [['query',value.queryFields],['page',value.pageFields]]){
    if(!Array.isArray(keys))continue;
    const names=allowed.filter(key=>keys.slice(0,40).includes(key));
    original+=' · '+label+' fields '+(names.join(',')||'none recognized');
   }
   if(['limit','large','timeout','expired','unreadable','nonjson','unknown','no growth','changed','read failed'].includes(value.stop)||typeof value.stop==='string'&&/^HTTP [1-5][0-9]{2}$/.test(value.stop))original+=' · capture stopped ('+value.stop+')';
   if(value.via==='xhr'||value.via==='fetch')original+=' · '+value.via;
   if(['GET','POST','other'].includes(value.method))original+=' '+value.method;
   if(value.started!==undefined)original+=(value.explicit===true?' · requested preload ':value.early===true?' · preload ':' · injected ')+number(value.started)+'ms';
  }
  function connect(){
   original=originalState='listening';
   return chrome.runtime.sendMessage({type:'omnium-original-history'}).then(value=>{
    if(originalState==='listening')formatOriginal(value);
   }).catch(()=>{if(originalState==='listening')original=originalState='unavailable';});
  }
  let capture=connect();
  globalThis.__omniumAwaitOriginal=async (expected,current=()=>true)=>{
   if(expected!==initial||chatId()!==initial||!current())return;
   let timer;
   try{
    const deadline=new Promise(resolve=>{timer=setTimeout(resolve,12000);});
    await Promise.race([capture,deadline]);
    // A restored tab can start before its document link exists. Reattach
    // once after binding, reusing any response already held by the preload.
    if(originalState==='unavailable'&&current()&&chatId()===initial){
     capture=connect();
     await Promise.race([capture,deadline]);
    }
   }
   finally{clearTimeout(timer);}
  };
  globalThis.__omniumRefreshHistory=async (expected,current=()=>true,loadEarlier)=>{
   if(expected!==initial||chatId()!==initial||(!['listening','unavailable'].includes(originalState)&&!original.includes('more pages')&&!(loadEarlier&&originalState==='messages')))return;
   try{
    const started=Date.now();
    let previousPages=0,awaitingCount=0,clickedAt=0,clicks=0;
    for(let i=0;i<32&&current()&&chatId()===initial&&Date.now()-started<7000;i++){
     const latest=await chrome.runtime.sendMessage({type:'omnium-original-history',snapshot:true,advance:previousPages>0&&!awaitingCount});
     if(!latest||!current()||chatId()!==initial)break;
     formatOriginal(latest);
     // A native request succeeded where the same /messages URL returned
     // 404 to the bridge. Let ChatGPT load this route through its own UI.
     if(loadEarlier&&originalState==='messages'&&latest.nativeMessages===true){
      previousPages=0;
      const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=20000;
      if(!valid(latest.count)||!valid(latest.distinct))break;
      const verified=['selected','single tip'].includes(latest.branch);
      const summary=latest.distinct+' contributing pages · '+latest.count+' entries · '+
       (verified?'root reached':'branch unverified');
      const report=state=>{comparisonReport='native · '+state+' · '+summary+' · older-button clicks '+clicks;};
      if(latest.oldest===true||latest.previous===false){report('oldest page reported');break;}
      if(latest.stop||latest.previous!==true||!latest.count||latest.pages>=8){report('partial');break;}
      if(awaitingCount&&latest.count<=awaitingCount){
       report('waiting for older messages');
       if(Date.now()-clickedAt>=2200)break;
       await new Promise(resolve=>setTimeout(resolve,200));
       continue;
      }
      if(!loadEarlier()){report('no available older-message button');break;}
      clicks++;awaitingCount=latest.count;clickedAt=Date.now();
      report('waiting for older messages');
      await new Promise(resolve=>setTimeout(resolve,200));
      continue;
     }
     if(awaitingCount||i>=7||!['previous','next'].includes(latest.relation)||latest.stop||!Number.isInteger(latest.pages)||latest.pages<=previousPages)break;
     previousPages=latest.pages;
    }
   }catch{}
  };
 }
 const counts=()=>({requests:0,exact:0,query:0,other:0,samples:[],olderKeys:new Set(),reads:new Map(),overflow:false,historySeen:false,blocked:false,missing:new Set()});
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
    const history=/^(?:backend-api|api)\/(?:f\/|v[12]\/)?conversations?\/:chat(?:\/(?:mapping|history|messages|turns|tree|nodes))?$/.test(route)&&
     parts.length<=8&&parts.filter(p=>p===id).length===1;
    if(history)out.historySeen=true;
    if(entry.responseStatus===200&&url.pathname==='/backend-api/conversations/'+id+'/messages'&&url.search.length<=4096&&url.searchParams.has('before')){
     for(const key of url.searchParams.keys())if(key!=='before'&&out.olderKeys.size<16&&diagnosticKey(key))out.olderKeys.add(key);
    }
    const restricted=url.search.length>2048||[...url.searchParams.keys()].some(key=>/auth|token|key|secret|sensitive|session|signature|cookie|password|credential|redirect|callback|action|mutation/i.test(key));
    const reason=!history?'auxiliary or unknown':entry.responseStatus!==200?'unconfirmed':restricted?'restricted query':'';
    if(history&&reason){
     if(entry.responseStatus===404&&!restricted){if(!url.search)out.missing.add(route);}
     else out.blocked=true;
    }
    if(reason){
     const sample=label+' skipped ('+reason+')';
     if(out.samples.length<8&&!out.samples.includes(sample))out.samples.push(sample);
     continue;
    }
    if(out.reads.size>=8&&!out.reads.has(url.href)){
     out.overflow=true;
     // Keep a newly seen route ahead of extra pages of one route.
     const seen=new Set(),entries=[...out.reads];
     if(entries.some(([,read])=>read.route===route))continue;
     const duplicate=entries.find(([,read])=>{if(seen.has(read.route))return true;seen.add(read.route);return false;});
     if(!duplicate)continue;
     out.reads.delete(duplicate[0]);
    }
    out.reads.set(url.href,{label,route,search:url.search,source:entry.initiatorType==='fetch'?'fetch':'xhr',at:Math.round(entry.startTime||0)});
   }catch{}
  }
 }
 // Only the two observed pagination settings may cross a requested reload.
 // Read from the same chat's successful older pages, even after reinjection.
 globalThis.__omniumOlderSettings=expected=>{
  if(!expected||expected!==chatId())return;
  const reads=globalThis.__omniumHistoryTiming(expected)?.reads||[];
  for(const read of reads.filter(item=>item.route==='backend-api/conversations/:chat/messages').sort((a,b)=>b.at-a.at)){
   const params=new URL(read.search,location.origin).searchParams;
   const turns=params.getAll('num_turns'),versions=params.getAll('include_has_versions');
   if(params.getAll('before').length===1&&params.get('before')&&turns.length===1&&versions.length===1&&
      /^(?:[1-9]|[1-9][0-9]|100)$/.test(turns[0])&&/^(?:true|false|0|1)$/.test(versions[0]))
    return {turns:turns[0],versions:versions[0]};
  }
 };
 const early=counts();
 let observer,full=false;
 globalThis.__omniumHistoryTiming=expected=>{
  const id=chatId();
  if(!id||expected&&id!==expected)return;
  const now=counts(),load=id===initial&&observer?early:null;
  count(performance.getEntriesByType('resource'),id,now);
  const format=c=>[c.requests,c.exact,c.query,c.other].join('/');
  const samples=[...new Set([...(load?.samples||[]),...now.samples])].slice(0,8);
  const reads=new Map([...now.reads,...(load?.reads||[])]);
  // Check both known base URLs alongside real page reads. Never synthesize
  // query values or retry a recorded miss. Keep observed routes first.
  const bases=[];
  if(!now.blocked&&!load?.blocked){
   for(const route of ['backend-api/conversation/:chat','backend-api/conversations/:chat']){
    if(now.missing.has(route)||load?.missing.has(route))continue;
    if([...reads.values()].some(read=>read.route===route&&!read.search))continue;
    bases.push({route,search:'',label:route+' (no query)'});
   }
  }
  const limited=reads.size+bases.length>8||now.overflow||load?.overflow;
  const observed=[...reads.values()].slice(0,8).map(read=>read.label+' '+read.source+' @'+read.at+'ms');
  const report='fetch/exact/query/other '+format(now)+' · load '+(load?format(load):'n/a')+(full?' · buffer full':'')+
   (limited?' · additional reads skipped (8 limit)':'')+(samples.length?' · '+samples.join(' | '):'')+
   (original&&observed.length?' · observed '+observed.join(' | '):'');
  const first=new Map(),rest=[];
  for(const read of reads.values()){
   if(first.has(read.route))rest.push(read);
   else first.set(read.route,read);
  }
  // Resource timing can outlive the preload and an extension update.
  const keys=new Set(id===initial?nativeKeys:[]);
  for(const key of [...now.olderKeys,...(load?.olderKeys||[])])if(keys.size<16)keys.add(key);
  const short=id===initial&&comparisonReport?comparisonReport:keys.size&&(id!==initial||originalState!=='messages')?'older page fields · '+[...keys].join(','):undefined;
  const detail=keys.size?' · older page fields '+[...keys].join(','):'';
  return {report:report+detail,comparisonReport:short,originalState:id===initial?originalState:undefined,original:id===initial?original:undefined,reads:[...first.values(),...bases,...rest].slice(0,8),historySeen:now.historySeen||!!load?.historySeen};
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
