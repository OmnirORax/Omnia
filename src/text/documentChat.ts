type Turn={role:'user'|'assistant';content:string};
type Account={index:number;name:string};
type Model={slug:string;name:string;efforts:string[]};
async function request<T>(body:object):Promise<T>{
 const response=await fetch('/api/local-chatgpt',{method:'POST',headers:{'content-type':'application/json','x-omnium-chatgpt':'1'},body:JSON.stringify(body)});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'Local ChatGPT unavailable.');
 return result as T;
}
async function streamChat(body:object,onDelta:(delta:string)=>void,signal?:AbortSignal):Promise<string>{
 const response=await fetch('/api/local-chatgpt',{method:'POST',headers:{'content-type':'application/json','x-omnium-chatgpt':'1'},body:JSON.stringify(body),signal});
 if(!response.ok){const result=await response.json();throw Error(result.error||'Local ChatGPT unavailable.');}
 if(!response.body)throw Error('ChatGPT stream unavailable.');
 const reader=response.body.getReader(),decoder=new TextDecoder();
 let buffer='',text:string|undefined;
 function line(value:string){
  if(!value.trim())return;
  const item=JSON.parse(value);
  if(typeof item.error==='string')throw Error(item.error);
  if(typeof item.delta==='string')onDelta(item.delta);
  if(typeof item.text==='string')text=item.text;
 }
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   buffer+=decoder.decode(value,{stream:true});
   let end;while((end=buffer.indexOf('\n'))!==-1){line(buffer.slice(0,end));buffer=buffer.slice(end+1);}
   if(buffer.length>2000000)throw Error('ChatGPT stream too large.');
  }
  buffer+=decoder.decode();if(buffer)line(buffer);
  if(text===undefined)throw Error('ChatGPT stream ended before completion.');
  return text;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export function documentChat(){
 let account:number|undefined,model:string|undefined,effort:string|undefined;
 const history:Turn[]=[];
 async function choose(){
  const {accounts}=await request<{accounts:Account[]}>({action:'accounts'});
  if(!accounts.length)throw Error('Sign in using node scripts/chatgpt-local.mjs first, then exit with /quit.');
  const choice=window.prompt(accounts.map((a,i)=> (i+1)+'. '+a.name).join('\n'),'1');
  if(choice===null)return false;
  const selected=accounts[Number(choice)-1];if(!selected)throw Error('Invalid connection.');
  const {models}=await request<{models:Model[]}>({action:'models',account:selected.index});
  const pick=window.prompt(models.map((m,i)=>(i+1)+'. '+m.name).join('\n'),'1');
  if(pick===null)return false;
  const chosen=models[Number(pick)-1];if(!chosen)throw Error('Invalid model.');
  const thinking=chosen.efforts.length?window.prompt(['0. Provider default',...chosen.efforts.map((e,i)=>(i+1)+'. '+e)].join('\n'),'0'):'0';
  if(thinking===null)return false;
  const value=thinking==='0'?undefined:chosen.efforts[Number(thinking)-1];
  if(thinking!=='0'&&!value)throw Error('Invalid thinking effort.');
  account=selected.index;model=chosen.slug;effort=value;return true;
 }
 return {async send(prompt:string,onDelta:(delta:string)=>void,signal?:AbortSignal){
  if(model===undefined&&!await choose())return;
  const input:Turn[]=[...history,{role:'user',content:prompt}];
  const text=await streamChat({action:'chat',account,model,effort,input},onDelta,signal);
  if(!text.trim())throw Error('Empty ChatGPT response.');
  return {text,accept(){history.push({role:'user',content:prompt},{role:'assistant',content:text});}};
 }};
}
