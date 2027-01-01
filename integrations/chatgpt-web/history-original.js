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
 const slot=Symbol.for('omnium.original.history.v70');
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
  function inspect(data,bytes){
   const result={state:'unknown',bytes,more:false};
   for(const body of [data,data?.conversation,data?.data,data?.data?.conversation,data?.result]){
    if(!body||typeof body!=='object')continue;
    if((body.conversation_id??body.id??id)!==id)continue;
    if(body.has_more===true||body.has_previous===true||body.next_cursor||body.previous_cursor)result.more=true;
    const nodes=body.mapping;
    let key=body.current_node;
    if(nodes&&typeof nodes==='object'&&!Array.isArray(nodes)){
     result.nodes=Object.keys(nodes).length;
     result.state='partial';
     if(typeof key!=='string')continue;
     const seen=new Set();
     result.users=result.answers=0;
     while(typeof key==='string'&&Object.hasOwn(nodes,key)&&!seen.has(key)){
      seen.add(key);
      const node=nodes[key],msg=node?.message;
      if(msg&&!msg.metadata?.is_visually_hidden_from_conversation){
       if(msg.author?.role==='user')result.users++;
       if(msg.author?.role==='assistant'&&(!msg.recipient||msg.recipient==='all')&&(!msg.channel||msg.channel==='final'))result.answers++;
      }
      key=node?.parent;
     }
     if(key===null)result.state='root';
     return result;
    }
    for(const field of ['turns','messages','items','nodes']){
     if(Array.isArray(body[field]))return {...result,state:field,count:body[field].length};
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
