// Local conversation state, separate from workspace JSON and credentials.
// The transport holds the existing local store lock around these operations.
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {writeLocalJSON} from './chatgpt-local.mjs';
import {validCacheTtl} from './openai-api-models.mjs';

const MAX_BYTES=1000000,MAX_STORAGE=16000000,MAX_TEXT=200000;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const validDocument=value=>Array.isArray(value)&&value.length===4&&value.every(Number.isFinite);
export const validText=value=>typeof value==='string'&&value.length<=MAX_TEXT&&Boolean(value.trim());
const validRevision=value=>value==='empty'||typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const validTurns=turns=>Array.isArray(turns)&&turns.every(t=>t&&['user','assistant'].includes(t.role)&&typeof t.content==='string'&&Boolean(t.content.trim()));
export function accountDirectory(directory,index,profile){
 if(!Number.isInteger(index)||index<0||typeof profile?.subject!=='string'||!profile.subject||typeof profile.clientId!=='string'||!profile.clientId)throw Error('Invalid ChatGPT conversation identity.');
 return join(directory,'conversations',digest([index,profile.clientId,profile.subject]));
}
export function localConversation(directory,index,profile,document){
 if(!validDocument(document))throw Error('Invalid ChatGPT conversation identity.');
 const folder=accountDirectory(directory,index,profile),path=join(folder,digest(document)+'.json');
 async function read(){
  let raw;
  try{raw=await readFile(path,'utf8');}catch(error){if(error.code==='ENOENT')return {version:1,revision:'empty',turns:[]};throw error;}
  const value=JSON.parse(raw);
  if(value?.version!==1||!validRevision(value.revision)||!validTurns(value.turns)||Buffer.byteLength(JSON.stringify(value.turns))>MAX_STORAGE)throw Error('Invalid local ChatGPT conversation history.');
  return value;
 }
 async function write(turns){
  await mkdir(folder,{recursive:true,mode:0o700});
  const value={version:1,revision:randomUUID(),turns};await writeLocalJSON(path,value);return value;
 }
 return {
  async input(prompt,position,contextWindow,linked=[],outputReserve=0,cacheMode){
   if(!validText(prompt))throw Error('Invalid ChatGPT message.');
   const current=await read();
   const {revision}=current;
   if(position!==undefined&&(!Number.isInteger(position)||position<0||position>=current.turns.length))throw Error('Invalid ChatGPT message.');
   const turns=position===undefined?current.turns:current.turns.slice(0,position);
   // Bound inference input independently of the full editable transcript.
   if(!Array.isArray(linked)||linked.length>10000||linked.some(entry=>!entry||!Number.isSafeInteger(entry.after)||entry.after<0||typeof entry.content!=='string'||!entry.content.trim()||(entry.cacheTtl!==undefined&&(!validCacheTtl(entry.cacheTtl)||cacheMode!=='marked'))))throw Error('Invalid connected context.');
   const contextMessages=linked.map(entry=>({role:'user',content:entry.cacheTtl?[{type:'input_text',text:entry.content,prompt_cache_breakpoint:{mode:'explicit',ttl:entry.cacheTtl}}]:entry.content}));
   const linkedBytes=contextMessages.reduce((total,entry)=>total+Buffer.byteLength(JSON.stringify(entry))+1,0);
   const message={role:'user',content:prompt};
   const budget=contextWindow===undefined?MAX_BYTES:Math.min(MAX_BYTES,Math.floor(contextWindow*0.75),contextWindow-outputReserve);
   // UTF-8 bytes plus JSON framing are a conservative token proxy, not a tokenizer.
   let remaining=budget-2-Buffer.byteLength(JSON.stringify(message))-linkedBytes,start=turns.length;
   if(linkedBytes&&remaining<0)throw Error('Connected context exceeds the estimated model input budget. Disable sources or consolidate context.');
   if(remaining<0)throw Error('Current message exceeds the estimated model input budget.');
   const selected=[];let offset=0;
   for(let i=turns.length-1;i>=0;i--){
    const turn=turns[i],size=Buffer.byteLength(JSON.stringify(turn))+1;
    if(size<=remaining){selected.unshift(turn);remaining-=size;start=i;continue;}
    if(remaining>128){
     let lo=0,hi=turn.content.length;
     while(lo<hi){const mid=Math.ceil((lo+hi)/2);const part={role:turn.role,content:turn.content.slice(-mid)};if(Buffer.byteLength(JSON.stringify(part))+1<=remaining)lo=mid;else hi=mid-1;}
     if(lo){selected.unshift({role:turn.role,content:turn.content.slice(-lo)});offset=turn.content.length-lo;}
    }
    break;
   }
   const input=[];let cursor=0;
   const first=turns.length-selected.length;
   // Preserve the append-only order of source events, even after regeneration.
   for(let i=0;i<=selected.length;i++){
    while(cursor<linked.length&&Math.min(linked[cursor].after,turns.length)<=first+i)input.push(contextMessages[cursor++]);
    if(i<selected.length)input.push(selected[i]);
   }
   input.push(...contextMessages.slice(cursor),message);
   return {revision,input,omitted:start,...(contextWindow===undefined?{}:{context:{used:Buffer.byteLength(JSON.stringify(input)),budget,window:contextWindow,start:turns.length-selected.length,offset}})};
  },
  async accept(revision,prompt,text,position){
   if(!validRevision(revision)||!validText(prompt)||!validText(text))throw Error('Invalid ChatGPT message.');
   const current=await read();
   if(current.revision!==revision)throw Error('ChatGPT conversation changed in another editor. Message not added to context.');
   if(position!==undefined&&(!Number.isInteger(position)||position<0||position>=current.turns.length))throw Error('Invalid ChatGPT message.');
   const turns=[...(position===undefined?current.turns:current.turns.slice(0,position)),{role:'user',content:prompt},{role:'assistant',content:text}];
   if(Buffer.byteLength(JSON.stringify(turns))>MAX_STORAGE)throw Error('ChatGPT conversation message exceeds the local history limit.');
   await write(turns);
  },
  async sync(turns){if(!validTurns(turns)||Buffer.byteLength(JSON.stringify(turns))>MAX_STORAGE)throw Error('Invalid ChatGPT message.');const current=await read();if('branches' in current||JSON.stringify(current.turns)!==JSON.stringify(turns))await write(turns);},
  async inspect(){const current=await read();return {revision:current.revision,turns:current.turns};}
 };
}
export async function removeAccountConversations(directory,index,profile){
 if(profile?.subject)await rm(accountDirectory(directory,index,profile),{recursive:true,force:true});
}
