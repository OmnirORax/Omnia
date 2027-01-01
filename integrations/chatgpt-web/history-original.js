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
 const slot=Symbol.for('omnium.original.history.v71');
 if(preload&&!early)return;
 if(window[slot])return window[slot].pending;
 const info={early,started:Math.round(globalThis.performance?.now?.()||0),fetches:0,xhrs:0};
 Object.defineProperty(window,slot,{value:info,configurable:true});
 const native=window.fetch,limit=4*1024*1024;
 const xhr=window.XMLHttpRequest?.prototype,send=xhr?.send;
 info.pending=new Promise(resolve=>{
  let done=false,reading=false,reader;
  const timer=setTimeout(()=>finish({state:reading?'timeout':'missed'}),60000);
  function restore(){if(window.fetch===observe)window.fetch=native;if(xhr&&xhr.send===observeXHR)xhr.send=send;}
  function finish(result){
   if(done)return;
   done=true;clearTimeout(timer);restore();
   if(reader)void reader.cancel().catch(()=>{});
   resolve(result&&location.pathname===path?{...result,started:info.started,early,via:info.via}:undefined);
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
   return {id:key??entry?.id??msg?.id??entry?.message_id,parent,user,reply,readable,time:msg?.create_time};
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
   result.users=result.answers=result.readable=0;
   for(const item of selected){
    if(item.user)result.users++;
    if(item.reply)result.answers++;
    if((item.user||item.reply)&&item.readable)result.readable++;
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
  function inspect(data,bytes){
   const result={state:'unknown',bytes,more:false};
   for(const body of [data,data?.conversation,data?.data,data?.data?.conversation,data?.result]){
    if(!body||typeof body!=='object')continue;
    if((body.conversation_id??body.id??id)!==id)continue;
    for(const page of [body,body.pagination,body.page_info,body.pageInfo]){
     if(!page)continue;
     if(page.has_more===true||page.has_previous===true||page.has_previous_page===true||page.has_next_page===true||
      page.hasNextPage===true||page.hasPreviousPage===true||page.next_cursor||page.previous_cursor)result.more=true;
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
     return analyze(result,list.map(item=>row(item)),head);
    }
   }
   return result;
  }
  function matches(value){
   if(!value)return false;
   const url=new URL(value);
   return url.origin===location.origin&&['/backend-api/conversations/'+id,'/backend-api/conversation/'+id].includes(url.pathname);
  }
  function loaded(){
   if(done||reading||location.pathname!==path||this.status!==200||!matches(this.responseURL))return;
   info.via='xhr';reading=true;restore();
   try{
    if(Number(this.getResponseHeader('content-length'))>limit)return finish({state:'large'});
    if(this.responseType==='json')return finish(inspect(this.response));
    if(this.responseType!==''&&this.responseType!=='text')return finish({state:'nonjson'});
    const text=this.responseText;
    if(text.length>limit)return finish({state:'large'});
    const bytes=new TextEncoder().encode(text).length;
    finish(bytes>limit?{state:'large'}:inspect(JSON.parse(text),bytes));
   }catch{finish({state:'unreadable'});}
  }
  function observeXHR(...args){
   if(!done&&!reading){info.xhrs++;this.addEventListener('loadend',loaded,{once:true});}
   return Reflect.apply(send,this,args);
  }
  async function capture(response){
   if(done||reading||location.pathname!==path||response.status!==200||response.redirected)return;
   if(!matches(response.url))return;
   info.via='fetch';
   reading=true;restore();
   try{
    if(!response.headers.get('content-type')?.includes('json'))return finish({state:'nonjson'});
    if(Number(response.headers.get('content-length'))>limit)return finish({state:'large'});
    reader=response.clone().body.getReader();
    const decoder=new TextDecoder();
    let bytes=0,json='';
    while(!done){
     const chunk=await reader.read();
     if(done||location.pathname!==path)return finish();
     if(chunk.done)break;
     bytes+=chunk.value.byteLength;
     if(bytes>limit)return finish({state:'large'});
     json+=decoder.decode(chunk.value,{stream:true});
    }
    finish(inspect(JSON.parse(json+decoder.decode()),bytes));
   }catch{finish({state:'unreadable'});}
  }
  function observe(...args){
   const pending=Reflect.apply(native,this,args);
   if(!done&&!reading){info.fetches++;pending.then(capture).catch(()=>{});}
   return pending;
  }
  window.fetch=observe;
  if(send)xhr.send=observeXHR;
 });
 if(!preload)return info.pending;
})();
