// Start before the app on a linked reload. The background script retrieves
// only the summary, after checking the exact tab, frame and conversation.
(()=>{
 const flag=Symbol.for('omnium.history.preload'),preload=window[flag]===true;
 delete window[flag];
 const key='omnium-history-reload';
 let early=false;
 try{
  const stamp=Number(sessionStorage.getItem(key));
  if(stamp)sessionStorage.removeItem(key);
  const age=Date.now()-stamp;
  early=age>=0&&age<30000&&performance.getEntriesByType('navigation')[0]?.type==='reload';
 }catch{}
 const path=location.pathname,id=/\/c\/([a-z0-9_-]+)\/?$/i.exec(path)?.[1];
 if(!id||location.origin!=='https://chatgpt.com')return;
 const slot=Symbol.for('omnium.original.history.v74');
 if(preload&&!early)return;
 if(window[slot])return window[slot].latest??window[slot].pending;
 const info={early,started:Math.round(globalThis.performance?.now?.()||0),fetches:0,xhrs:0};
 Object.defineProperty(window,slot,{value:info,configurable:true});
 const native=window.fetch,limit=4*1024*1024;
 const xhr=window.XMLHttpRequest?.prototype,send=xhr?.send;
 info.pending=new Promise(resolve=>{
  let done=false,reading=false,reader,headId,pages=0,overlap=0,used=0;
  let distinct=0,continuation,following=false,forwarded=0;
  const visited=new Set(),starts=new Set();
  let boundary;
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
   const summary=result&&current?{...result,started:info.started,early,via:info.via,method:info.method,queryFields:[...queryFields],pageFields:[...pageFields]}:undefined;
   if(summary?.pages||!info.latest)info.latest=summary;
   else if(summary)info.latest.stop=summary.state;
   resolve(info.latest);
   if(reader)void reader.cancel().catch(()=>{});
   reader=undefined;reading=false;
   if(summary?.pages&&summary.more&&!summary.stop&&pages<8&&used<limit)return;
   done=true;clearTimeout(timer);restore();merged.clear();visited.clear();starts.clear();boundary=continuation=undefined;delete info.advance;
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
  // Prefer a supplied link. Otherwise require a successful native GET that
  // used the preceding start cursor and actually returned older messages.
  function previousPage(base,result,cursor,older){
   if(!base||info.method!=='GET'||base.length>4096)return;
   const url=new URL(base);
   const prior=boundary;
   if(!prior){
    if(result.previous===true&&validCursor(cursor)){
     boundary={path:url.pathname,cursor};starts.add(cursor);
     result.transition='waiting';
    }
    return;
   }
   if(!older){result.transition=result.added?'no earlier timestamp':'repeat';return;}
   if(url.pathname!==prior.path||url.username||url.password||url.hash)return;
   const pairs=[...url.searchParams];
   const matching=pairs.filter(([,value])=>value===prior.cursor);
   if(matching.length!==1){result.transition='no unique match';return;}
   const name=matching[0][0];
   if(!/^(?:before|cursor|start|end|before_cursor|start_cursor|end_cursor|previous_cursor|prev_cursor|pagination_cursor|messages_before|before_id)$/.test(name)||
      pairs.some(([key])=>!fields.includes(key)||url.searchParams.getAll(key).length!==1)){
    result.transition='restricted query';return;
   }
   result.transition='matched';result.cursorField=name;
   if(result.previous!==true||!validCursor(cursor)||starts.has(cursor))return;
   starts.add(cursor);boundary={path:url.pathname,cursor};
   url.searchParams.set(name,cursor);
   if(url.href.length>4096||visited.has(url.href))return;
   return {href:url.href,relation:'previous'};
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
   let cursor;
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
     if(page.end_cursor)result.endCursor=true;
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
     const before=merged.size,priorTime=earliest;
     for(const item of rows){
      if(merged.has(item.id)){overlap++;continue;}
      merged.set(item.id,item);
      if(item.time!==undefined)earliest=Math.min(earliest,item.time);
     }
     pages++;
     const added=merged.size-before;
     if(added)distinct++;
     Object.assign(result,{distinct,added,forwarded});
     if(base&&base.length<=4096&&[...new URL(base).searchParams.keys()].every(key=>fields.includes(key)))visited.add(base);
     const learned=previousPage(base,result,cursor,Number.isFinite(priorTime)&&earliest<priorTime);
     const supplied=adjacent(base,header,body,result);
     // A repeat of the newest page cannot undo a verified older boundary.
     continuation=supplied??learned??(!added&&!following?continuation:undefined);
     if(continuation){
      result.relation=continuation.relation;
      result.more=true;
     }
     if(following&&!added){result.stop='no growth';continuation=undefined;delete result.relation;}
     if(result.previous===false&&result.transition==='matched'&&!supplied)result.oldest=true;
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
   if(url.origin!==location.origin||!['/backend-api/conversations/'+id,'/backend-api/conversation/'+id].includes(url.pathname))return false;
   for(const field of fields)if(url.searchParams.has(field))queryFields.add(field);
   return true;
  }
  function loaded(){
   if(done||reading||location.pathname!==path||this.status!==200||!matches(this.responseURL))return;
   info.via='xhr';reading=true;
   try{
    if(Number(this.getResponseHeader('content-length'))>limit-used)return finish({state:'large'});
    if(this.responseType==='json')return finish(inspect(this.response));
    if(this.responseType!==''&&this.responseType!=='text')return finish({state:'nonjson'});
    const text=this.responseText;
    if(text.length>limit-used)return finish({state:'large'});
    const bytes=new TextEncoder().encode(text).length;
    finish(bytes>limit-used?{state:'large'}:inspect(JSON.parse(text),bytes));
   }catch{finish({state:'unreadable'});}
  }
  function observeXHR(...args){
   if(!done&&!reading){info.xhrs++;this.addEventListener('loadend',loaded,{once:true});}
   return Reflect.apply(send,this,args);
  }
  async function capture(response,args,direct=false){
   if(done||reading||location.pathname!==path||response.status!==200||response.redirected)return;
   if(!matches(response.url))return;
   info.via='fetch';
   const method=String(args[1]?.method??args[0]?.method??'GET').toUpperCase();
   info.method=['GET','POST'].includes(method)?method:'other';
   reading=true;
   try{
    if(!response.headers.get('content-type')?.includes('json'))return finish({state:'nonjson'});
    if(Number(response.headers.get('content-length'))>limit-used)return finish({state:'large'});
    reader=(direct?response:response.clone()).body.getReader();
    const decoder=new TextDecoder();
    let bytes=0,json='';
    while(!done){
     const chunk=await reader.read();
     if(done||location.pathname!==path)return finish();
     if(chunk.done)break;
     bytes+=chunk.value.byteLength;
     if(bytes>limit-used)return finish({state:'large'});
     json+=decoder.decode(chunk.value,{stream:true});
    }
    finish(inspect(JSON.parse(json+decoder.decode()),bytes,response.url,response.headers.get('link')));
   }catch{finish({state:'unreadable'});}
  }
  // Called on explicit Check only. The background verifies the frame and
  // active document link again before each hop. Keep the original capture budget.
  info.advance=async()=>{
   if(done||following||reading||!continuation||location.pathname!==path)return info.latest;
   const {href}=continuation;
   continuation=undefined;following=true;forwarded++;
   const before=pages;
   try{
    const response=await native.call(window,href,{method:'GET',mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)});
    if(done||location.pathname!==path||pages!==before||reading||response.status!==200||response.url!==href||response.redirected){
     void response.body?.cancel().catch(()=>{});
     if(!done&&pages===before&&info.latest)info.latest.stop=response.status!==200?'HTTP '+response.status:'changed';
    }else await capture(response,[],true);
   }catch{if(info.latest)info.latest.stop='read failed';}
   finally{following=false;}
   return location.pathname===path?info.latest:undefined;
  };
  function observe(...args){
   const pending=Reflect.apply(native,this,args);
   if(!done&&!reading){info.fetches++;pending.then(response=>capture(response,args)).catch(()=>{});}
   return pending;
  }
  window.fetch=observe;
  if(send)xhr.send=observeXHR;
 });
 if(!preload)return info.pending;
})();
