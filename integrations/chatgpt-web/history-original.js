// Start before the app on a linked reload. The background script retrieves
// only the summary, after checking the exact tab, frame and conversation.
(()=>{
 const flag=Symbol.for('omnium.history.preload'),preload=window[flag]===true;
 delete window[flag];
 const key='omnium-history-reload';
 const path=location.pathname,id=/\/c\/([a-z0-9_-]+)\/?$/i.exec(path)?.[1];
 let early=false,explicit=false,reloadSettings,settingsSource;
 if(preload)try{
  const raw=sessionStorage.getItem(key);
  if(raw!==null)sessionStorage.removeItem(key);
  const marker=JSON.parse(raw);
  const age=Date.now()-(marker?.at??marker);
  // Navigation timing can still be empty at document_start. Only an
  // explicit, matching reload may proceed without Chrome's reload signal.
  if(age>=0&&age<30000){
   explicit=marker?.path===path&&Number.isSafeInteger(marker.at);
   if(explicit&&typeof marker.settings?.turns==='string'&&typeof marker.settings.versions==='string'&&
      /^(?:[1-9]|[1-9][0-9]|100)$/.test(marker.settings.turns)&&/^(?:true|false|0|1)$/.test(marker.settings.versions))
    reloadSettings=marker.settings;
   early=explicit||(Number.isSafeInteger(marker)&&performance.getEntriesByType('navigation')[0]?.type==='reload');
  }
 }catch{}
 if(!id||location.origin!=='https://chatgpt.com')return;
 const slot=Symbol.for('omnium.original.history.v95');
 if(preload&&!early)return;
 if(window[slot])return window[slot].latest??window[slot].pending;
 const info={early,explicit,started:Math.round(globalThis.performance?.now?.()||0),fetches:0,xhrs:0};
 Object.defineProperty(window,slot,{value:info,configurable:true});
 const native=window.fetch,limit=4*1024*1024;
 const xhr=window.XMLHttpRequest?.prototype,send=xhr?.send;
 info.pending=new Promise(resolve=>{
  let done=false,reading=false,headId,pages=0,overlap=0,used=0;
  let distinct=0,continuation,following=false,forwarded=0,transport,failedStatus;
  const waiting=[],activeReaders=new Set();
  let reserved=0,overlapping=0;
  const visited=new Set(),starts=new Set();
  const diagnosticKey=key=>typeof key==='string'&&/^[a-z_][a-z0-9_.-]{0,63}$/i.test(key)&&
  !/auth|token|key|secret|sensitive|session|signature|cookie|password|credential|redirect|callback|action|mutation|private|[0-9]{6}|[a-f0-9]{16}/i.test(key);
  let nativeKeys;
  let boundary,failedPage,comparison,comparisonExtra=false,extraFields,unknownFields=0,learnedAt;
  // Only bounded page sizes can travel from the bootstrap URL to /messages.
  const sizes=['num_turns','num_messages','turn_count','message_count','max_turns','max_messages','turns_per_page','messages_per_page','page_size','pageSize','limit','turn_limit','message_limit','last','turns'];
  const pageSize=(key,value)=>sizes.includes(key)&&/^(?:[1-9]|[1-9][0-9]|100)$/.test(value);
  const validCursor=value=>typeof value==='string'&&value.length>=4&&value.length<=1024;
  const merged=new Map(),queryFields=new Set(),pageFields=new Set();
  const validId=value=>typeof value==='string'&&value.length>0&&value.length<=200;
  const fields=['cursor','before','after','offset','limit','page','page_size','order','direction','start','end','message_id','node_id','before_id','after_id','start_cursor','end_cursor','next_cursor','previous_cursor','prev_cursor','has_more','has_previous','has_previous_page','has_next_page','hasNextPage','hasPreviousPage','next','previous','next_page','previous_page','last_message_id','first_message_id','first','last','turns','message_limit','turn_limit','before_cursor','after_cursor','messages_before','messages_after','pagination_cursor'];
  const timer=setTimeout(()=>finish({state:reading?'timeout':pages?'expired':'missed'}),60000);
  timer?.unref?.();
  function restore(){if(window.fetch===observe)window.fetch=native;if(xhr&&xhr.send===observeXHR)xhr.send=send;}
  function finish(result){
   if(done)return;
   const current=location.pathname===path;
   const summary=result&&current?{...result,settingsSource,overlapping,started:info.started,early,explicit,via:info.via,method:info.method,queryFields:[...queryFields],pageFields:[...pageFields]}:undefined;
   if(summary?.pages&&failedStatus&&!comparison)summary.stop=failedStatus;
   if(summary?.pages||!info.latest)info.latest=summary;
   else if(summary)info.latest.stop=summary.state;
   resolve(info.latest);
   reading=false;
   if(summary?.pages&&summary.more&&(!summary.stop||summary.stop===failedStatus)&&pages<8&&used<limit){
    drain();return;
   }
   for(const reader of activeReaders)void reader.cancel().catch(()=>{});
   waiting.length=0;
   done=true;clearTimeout(timer);restore();merged.clear();visited.clear();starts.clear();failedPage=boundary=continuation=undefined;delete info.advance;
  }
  // Normalize only structural data. Keep message bodies and identifiers local.
  function row(entry,key){
   const msg=entry?.message??entry,meta=msg?.metadata;
   const role=meta?.is_visually_hidden_from_conversation?null:msg?.author?.role??msg?.role;
   const user=role==='user',reply=role==='assistant'&&(!msg.recipient||msg.recipient==='all')&&(!msg.channel||msg.channel==='final');
   const content=msg?.content;
   const text=part=>typeof part==='string'&&part.trim().length>0;
   const readable=text(content)||text(content?.text)||text(msg?.text)||
    (Array.isArray(content?.parts)&&content.parts.some(part=>text(part)||text(part?.text)));
   let parent;
   for(const obj of [entry,msg,meta]){
    if(!obj||typeof obj!=='object')continue;
    for(const field of ['parent','parent_id','parent_message_id']){
     if(Object.hasOwn(obj,field)){parent=obj[field];break;}
    }
    if(parent!==undefined)break;
   }
   return {id:key??entry?.id??msg?.id??entry?.message_id,parent,user,reply,readable,time:Number.isFinite(msg?.create_time)?msg.create_time:undefined};
  }
  function analyze(result,rows,head){
   const index=new Map(),parents=new Set();
   let roots=0,links=0,duplicates=0,up=false,down=false,last;
   for(const item of rows){
    if(typeof item.id==='string'&&item.id){
     if(index.has(item.id))duplicates++;
     index.set(item.id,item);
    }
    if(item.parent===null)roots++;
    if(typeof item.parent==='string'){parents.add(item.parent);links++;}
    if(Number.isFinite(item.time)){
     if(item.time>last)up=true;
     if(item.time<last)down=true;
     last=item.time;
    }
   }
   const leaves=rows.filter(item=>index.has(item.id)&&!parents.has(item.id));
   Object.assign(result,{ids:index.size,links,roots,leaves:leaves.length,
    missing:[...parents].filter(key=>!index.has(key)).length,duplicates,
    order:up&&down?'mixed':up?'ascending':down?'descending':'unknown'});
   let selected=rows;
   result.branch='unresolved';
   if(!duplicates&&index.size===rows.length&&rows.length){
    const inferred=head==null&&leaves.length===1;
    let key=inferred?leaves[0].id:head;
    if(index.has(key)){
     const seen=new Set(),chain=[];
     while(index.has(key)&&!seen.has(key)){
      seen.add(key);
      const item=index.get(key);
      chain.push(item);key=item.parent;
     }
     if(key===null){
      selected=chain.reverse();
      result.branch=inferred?'single tip':'selected';
     }else result.branch=seen.has(key)?'cycle':'partial';
    }else if(head!=null)result.branch='missing tip';
   }
   result.users=result.answers=result.readable=result.textUsers=result.textAnswers=0;
   for(const item of selected){
    if(item.user)result.users++;
    if(item.reply)result.answers++;
    if((item.user||item.reply)&&item.readable)result.readable++;
    if(item.readable&&item.user)result.textUsers++;
    if(item.readable&&item.reply)result.textAnswers++;
   }
   result.selected=selected.length;
   if(result.branch==='selected'||result.branch==='single tip'){
    let pending=false;
    result.pairs=0;
    for(const item of selected){
     if(item.user)pending=item.readable;
     if(item.reply&&pending&&item.readable){result.pairs++;pending=false;}
    }
   }
   return result;
  }
  // The initial conversation GET and older /messages pages use different paths.
  // Only propose the observed before route for a dated newest page. The
  // explicit check authorizes each GET. Never copy arbitrary query strings.
  function previousPage(base,result,cursor,older){
   if(!base||info.method!=='GET'||base.length>4096)return;
   const url=new URL(base);
   const prior=boundary;
   if(!prior){
    if(result.previous===true&&validCursor(cursor)){
     boundary={path:url.pathname,cursor};starts.add(cursor);
     result.transition='waiting';
     if(url.pathname==='/backend-api/conversations/'+id&&result.next===false&&result.endCursor&&Number.isFinite(earliest)){
      const previous=new URL(url.pathname+'/messages',location.origin);
      previous.searchParams.set('before',cursor);
      const sizesFound=[...url.searchParams].filter(([key,value])=>pageSize(key,value));
      if(reloadSettings){
       previous.searchParams.set('num_turns',reloadSettings.turns);
       previous.searchParams.set('include_has_versions',reloadSettings.versions);
       settingsSource='native';
      }else if(sizesFound.length===1&&url.searchParams.getAll(sizesFound[0][0]).length===1){
       previous.searchParams.set(...sizesFound[0]);
       result.pageSizeField=sizesFound[0][0];
       const versions=url.searchParams.getAll('include_has_versions');
       if(versions.length===1&&/^(?:true|false|0|1)$/.test(versions[0])){
        previous.searchParams.set('include_has_versions',versions[0]);
        settingsSource='initial';
       }else settingsSource='partial';
      }
      result.transition='proposed';result.cursorField='before';
      return {href:previous.href,relation:'previous'};
     }
    }
    return;
   }
   if(!older){result.transition=result.added?'no earlier timestamp':'repeat';return;}
   const subroute=prior.path==='/backend-api/conversations/'+id&&url.pathname===prior.path+'/messages';
   if((url.pathname!==prior.path&&!subroute)||url.username||url.password||url.hash)return;
   const pairs=[...url.searchParams];
   const matching=pairs.filter(([,value])=>value===prior.cursor);
   if(matching.length!==1){result.transition='no unique match';return;}
   const name=matching[0][0];
   const messages=url.pathname==='/backend-api/conversations/'+id+'/messages'&&name==='before';
   // An observed successful older GET is a local template. Its extra fields
   // never become part of the summary or the set of fields allowed on links.
   const restricted=pairs.some(([key,value])=>{
    if(sizes.includes(key))return !pageSize(key,value)||url.searchParams.getAll(key).length!==1;
    if(!messages)return !fields.includes(key)||url.searchParams.getAll(key).length!==1;
    if(key==='before')return url.searchParams.getAll(key).length!==1;
    return !diagnosticKey(key)||/^(?:after|cursor|offset|page|start|end|before|.*_cursor|.*_id|sig|code|jwt|csrf|xsrf|bearer|nonce|access|state)$/i.test(key);
   });
   if(restricted||(subroute&&name!=='before')||!/^(?:before|cursor|start|end|before_cursor|start_cursor|end_cursor|previous_cursor|prev_cursor|pagination_cursor|messages_before|before_id)$/.test(name)){
    result.transition='restricted query';return;
   }
   result.transition='matched';result.cursorField=name;
   if(result.previous!==true||!validCursor(cursor)||starts.has(cursor))return;
   let href;
   if(messages){
    // URLSearchParams.set would normalize every other field (including
    // escaping, spaces and bare flags). Splice just the cursor value.
    const raw=url.search.slice(1).split('&');
    const index=raw.findIndex(part=>part.startsWith('before='));
    if(index<0)return;
    raw[index]='before='+encodeURIComponent(cursor);
    href=url.origin+url.pathname+'?'+raw.join('&');
   }else{
    url.searchParams.set(name,cursor);
    href=url.href;
   }
   if(href.length>4096||visited.has(href))return;
   starts.add(cursor);boundary={path:url.pathname,cursor};
   return {href,relation:'previous',messages};
  }
  function adjacent(base,header,body,result){
   if(!base||info.method!=='GET')return;
   const source=new URL(base);
   const options=[];
   for(const match of (header||'').slice(0,8192).matchAll(/<([^>]+)>\s*;\s*rel="?(prev|previous|next)"?(?=\s|,|;|$)/gi))
    options.push([match[2].toLowerCase(),match[1]]);
   for(const links of [body.links,body._links,body.pagination?.links,body.page_info?.links,body.pagination,body]){
    for(const rel of ['prev','previous','next']){
     const value=links?.[rel];
     if(value)options.push([rel,value.href??value]);
    }
   }
   for(const [rel,value] of options){
    if(typeof value!=='string'||value.length>2048||!/^(?:https:\/\/|\/|\?)/.test(value))continue;
    const previous=rel!=='next';
    if(previous?result.previous===false:result.next===false)continue;
    if(result.previous===true&&!previous)continue;
    let url;
    try{url=new URL(value,source);}catch{continue;}
    if(url.origin!==location.origin||url.pathname!==source.pathname||url.username||url.password||url.hash||!url.search||
       url.href===base||visited.has(url.href))continue;
    const keys=[...url.searchParams.keys()];
    if(!keys.length||keys.some(key=>!fields.includes(key)||url.searchParams.getAll(key).length!==1))continue;
    if(!keys.some(key=>/cursor|before|after|offset|^page$|^start$|^end$/.test(key)))continue;
    return {href:url.href,relation:previous?'previous':'next'};
   }
  }
  let earliest=Infinity;
  function inspect(data,bytes,base,header){
   let cursor,endCursor;
   const result={state:'unknown',bytes,more:false};
   for(const body of [data,data?.conversation,data?.data,data?.data?.conversation,data?.result]){
    if(!body||typeof body!=='object')continue;
    if((body.conversation_id??body.id??id)!==id)continue;
    for(const page of [body,body.pagination,body.page_info,body.pageInfo]){
     if(!page)continue;
     for(const field of fields)if(Object.hasOwn(page,field)&&page[field]!=null)pageFields.add(field);
     if(page.has_more===true||page.has_previous===true||page.has_previous_page===true||page.has_next_page===true||
      page.hasNextPage===true||page.hasPreviousPage===true||page.next_cursor||page.previous_cursor)result.more=true;
     const previous=page.has_previous_page??page.hasPreviousPage??page.has_previous;
     const next=page.has_next_page??page.hasNextPage;
     if(typeof previous==='boolean')result.previous=previous;
     if(typeof next==='boolean')result.next=next;
     if(page.start_cursor){result.startCursor=true;cursor=page.start_cursor;}
     if(page.end_cursor){result.endCursor=true;endCursor=page.end_cursor;}
     if(page.has_previous===false||page.has_previous_page===false||page.hasPreviousPage===false)result.noPrevious=true;
     const total=page.total_count??page.total;
     if(Number.isSafeInteger(total)&&total>=0)result.total=total;
    }
    const nodes=body.mapping,head=body.current_node??body.current_node_id??body.current_message_id??data.current_node;
    if(nodes&&typeof nodes==='object'&&!Array.isArray(nodes)&&typeof head==='string'){
     const entries=Object.entries(nodes);
     result.nodes=entries.length;
     if(entries.length>20000)return {...result,state:'large'};
     analyze(result,entries.map(([key,item])=>row(item,key)),head);
     result.state=result.branch==='selected'?'root':'partial';
     return result;
    }
    for(const field of ['messages','nodes','turns','items']){
     const list=body[field];
     if(!Array.isArray(list))continue;
     result.count=list.length;
     if(list.length>20000)return {...result,state:'large'};
     result.state=field;
     const rows=list.map(item=>row(item));
     // Retain structural flags and short IDs only, within the original time/byte budget.
     if(field!=='messages'||!rows.length||!rows.every(item=>validId(item.id)&&
       (item.parent==null||validId(item.parent)))||new Set(rows.map(item=>item.id)).size!==rows.length)
      return analyze(result,rows,head);
     if(merged.size+rows.length>20000)return {state:'large'};
     if(!pages&&validId(head))headId=head;
     // Discovery is independent of the much narrower replay rules.
     if(base&&base.length<=4096&&info.method==='GET'){
      const url=new URL(base);
      if(url.pathname==='/backend-api/conversations/'+id+'/messages'&&url.searchParams.has('before')){
       const keys=[...url.searchParams.keys()].filter(key=>key!=='before'&&diagnosticKey(key));
       if(keys.length)nativeKeys=[...new Set([...(nativeKeys||[]),...keys])].slice(0,16);
      }
     }
     // Only compare the first successful native older page after a failed
     // direct read. Keep URL and cursor values inside this short-lived hook.
     if(failedPage&&!comparison&&base&&base.length<=4096&&info.method==='GET'){
      const url=new URL(base);
      if(url.pathname===failedPage.path&&rows.some(item=>!merged.has(item.id)&&item.time<earliest)){
       const values=url.searchParams.getAll('before'),value=values[0];
       comparison=base===failedPage.href?'same URL':
        values.length!==1?'missing or ambiguous before':
        value===failedPage.start?'start cursor':value===failedPage.end?'end cursor':
        merged.has(value)?'message ID':'other value';
       const extras=[...url.searchParams].filter(([key])=>key!=='before');
       comparisonExtra=extras.length>0;
       extraFields=extras.filter(([key,value])=>pageSize(key,value)).map(([key])=>key);
       unknownFields=extras.length-extraFields.length;
       failedPage=undefined;
      }
     }
     if(base&&info.method==='GET'){
      const route=new URL(base).pathname;
      result.nativeMessages=route==='/backend-api/conversations/'+id||route==='/backend-api/conversations/'+id+'/messages';
     }
     const before=merged.size,priorTime=earliest;
     for(const item of rows){
      if(merged.has(item.id)){overlap++;continue;}
      merged.set(item.id,item);
      if(item.time!==undefined)earliest=Math.min(earliest,item.time);
     }
     pages++;
     const added=merged.size-before;
     if(added)distinct++;
     Object.assign(result,{distinct,added,forwarded,transport,comparison,comparisonExtra,extraFields,unknownFields,nativeKeys});
     if(base&&base.length<=4096&&[...new URL(base).searchParams.keys()].every(key=>fields.includes(key)))visited.add(base);
     const learned=previousPage(base,result,cursor,Number.isFinite(priorTime)&&earliest<priorTime);
     // A native success with the expected cursor can resume at the next
     // boundary once. Never retry a failed URL or continue after a second denial.
     if(failedStatus==='HTTP 404'&&!learnedAt&&comparison==='start cursor'&&learned?.messages){
      learnedAt=forwarded;
      failedStatus=undefined;
     }
     Object.assign(result,{failedStatus,learnedAt});
     const supplied=learned?.messages?undefined:adjacent(base,header,body,result);
     if(learned&&boundary?.cursor===cursor&&validCursor(endCursor))boundary.end=endCursor;
     if(supplied&&result.transition==='proposed'){result.transition='waiting';delete result.cursorField;}
     // A repeat of the newest page cannot undo a verified older boundary.
     continuation=supplied??learned??(!added&&!following?continuation:undefined);
     if(failedStatus)continuation=undefined;
     if(continuation){
      result.relation=continuation.relation;
      result.more=true;
     }
     if(following===base&&!added){result.stop='no growth';continuation=undefined;delete result.relation;}
     if(result.previous===false&&result.transition==='matched'){
      // has_next_page points back at newer messages already captured.
      result.oldest=true;result.more=false;continuation=undefined;delete result.relation;
     }
     used+=bytes??limit;
     Object.assign(result,{pages,overlap,count:merged.size,bytes:bytes===undefined?undefined:used});
     if(result.more&&(pages>=8||used>=limit))result.stop='limit';
     return analyze(result,[...merged.values()],headId);
    }
   }
   return result;
  }
  function matches(value){
   if(!value)return false;
   const url=new URL(value);
   if(url.origin!==location.origin||url.username||url.password||url.hash)return false;
   const route=/^\/(?:backend-api|api)\/(?:f\/|v[12]\/)?conversations?\/([a-z0-9_-]+)(?:\/(?:mapping|history|messages|turns|tree|nodes))?$/.exec(url.pathname);
   if(route?.[1]!==id)return false;
   for(const field of fields)if(url.searchParams.has(field))queryFields.add(field);
   return true;
  }
  // Read clones immediately, commit in response arrival order. Never let a
  // slow first body cause a later page to be missed or block the page itself.
  function enqueue(via,method,base,header,body){
   if(reading)overlapping++;
   waiting.push({via,method,base,header,body});
   drain();
  }
  async function drain(){
   if(done||reading||!waiting.length)return;
   reading=true;
   const item=waiting.shift();
   info.via=item.via;info.method=item.method;
   try{
    const part=await item.body;
    if(done||location.pathname!==path)return finish();
    if(part.state)return finish(part);
    reserved-=part.bytes;
    finish(inspect(JSON.parse(part.json),part.bytes,item.base,item.header));
   }catch{finish({state:'unreadable'});}
  }
  function loaded(){
   if(done||pages+waiting.length+Number(reading)>=8||location.pathname!==path||this.status!==200||!matches(this.responseURL))return;
   try{
    if(Number(this.getResponseHeader('content-length'))>limit-used-reserved)return enqueue('xhr',undefined,null,null,{state:'large'});
    if(!['','text','json'].includes(this.responseType))return enqueue('xhr',undefined,null,null,{state:'nonjson'});
    const json=this.responseType==='json'?JSON.stringify(this.response):this.responseText;
    if(json.length>limit-used-reserved)return enqueue('xhr',undefined,null,null,{state:'large'});
    const bytes=new TextEncoder().encode(json).length;
    if(bytes>limit-used-reserved)return enqueue('xhr',undefined,null,null,{state:'large'});
    reserved+=bytes;
    enqueue('xhr',undefined,null,null,{json,bytes});
   }catch{enqueue('xhr',undefined,null,null,{state:'unreadable'});}
  }
  function observeXHR(...args){
   if(!done){info.xhrs++;this.addEventListener('loadend',loaded,{once:true});}
   return Reflect.apply(send,this,args);
  }
  async function readBody(response,direct){
   let reader;
   try{
    if(!response.headers.get('content-type')?.includes('json'))return {state:'nonjson'};
    if(Number(response.headers.get('content-length'))>limit-used-reserved)return {state:'large'};
    reader=(direct?response:response.clone()).body.getReader();
    activeReaders.add(reader);
    const decoder=new TextDecoder();
    let bytes=0,json='';
    while(!done){
     const chunk=await reader.read();
     if(chunk.done)break;
     if(done||location.pathname!==path)return {state:'changed'};
     reserved+=chunk.value.byteLength;
     bytes+=chunk.value.byteLength;
     if(reserved+used>limit)return {state:'large'};
     json+=decoder.decode(chunk.value,{stream:true});
    }
    return {json:json+decoder.decode(),bytes};
   }catch{return {state:'unreadable'};}
   finally{if(reader){activeReaders.delete(reader);void reader.cancel().catch(()=>{});}}
  }
  // A page wrapper can call our observer and return the very same Response.
  // Read it once, leaving the page's copy available to its own consumers.
  const captured=new WeakSet();
  function capture(response,args,direct=false){
   if(done||pages+waiting.length+Number(reading)>=8||location.pathname!==path||response.status!==200||response.redirected)return;
   if(captured.has(response)||!matches(response.url))return;
   captured.add(response);
   const method=String(args[1]?.method??args[0]?.method??'GET').toUpperCase();
   enqueue('fetch',['GET','POST'].includes(method)?method:'other',response.url,response.headers.get('link'),readBody(response,direct));
  }
  info.snapshot=async()=>{
   const started=Date.now();
   while(!done&&reading&&Date.now()-started<1200)await new Promise(next=>setTimeout(next,25));
   return location.pathname===path?info.latest:undefined;
  };
  // Called on explicit Check only. The background verifies the frame and
  // active document link again before each hop. Keep the original capture budget.
  info.advance=async()=>{
   if(done||following||reading||failedStatus||!continuation||location.pathname!==path)return info.latest;
   const {href}=continuation;
   continuation=undefined;following=href;forwarded++;
   const before=distinct;
   const request=window.fetch===observe?native:window.fetch;
   transport=request===native?'browser':'page';
   Object.assign(info.latest,{transport,forwarded});
   function stop(reason){
    if(done||location.pathname!==path||distinct!==before||!info.latest)return;
    failedStatus=reason;
    const url=new URL(href);
    if(reason==='HTTP 404'&&url.pathname==='/backend-api/conversations/'+id+'/messages'&&url.searchParams.has('before')){
     failedPage={href,path:url.pathname,start:boundary?.cursor,end:boundary?.end};
    }
    info.latest.stop=reason;
    delete info.latest.relation;
   }
   try{
    const response=await request.call(window,href,{method:'GET',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)});
    if(response.status!==200||response.url!==href||response.redirected){
     void response.body?.cancel().catch(()=>{});
     stop(response.status!==200?'HTTP '+response.status:'changed');
    }else if(!done&&location.pathname===path){
     if(!captured.has(response)&&distinct===before)capture(response,[],true);
     else void response.body?.cancel().catch(()=>{});
     await info.snapshot();
    }
   }catch{stop('read failed');}
   finally{following=false;}
   return location.pathname===path?info.latest:undefined;
  };
  function observe(...args){
   const pending=Reflect.apply(native,this,args);
   if(!done){info.fetches++;pending.then(response=>capture(response,args)).catch(()=>{});}
   return pending;
  }
  window.fetch=observe;
  if(send)xhr.send=observeXHR;
 });
 if(!preload)return info.pending;
})();
