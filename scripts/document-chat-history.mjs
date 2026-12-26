// Local conversation state, separate from workspace JSON and credentials.
// The transport holds the existing local store lock around these operations.
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {writeLocalJSON} from './chatgpt-local.mjs';

const MAX_TURNS=200,MAX_BYTES=1000000,MAX_TEXT=200000;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const validDocument=value=>Array.isArray(value)&&value.length===4&&value.every(Number.isFinite);
export const validText=value=>typeof value==='string'&&value.length<=MAX_TEXT&&Boolean(value.trim());
const validRevision=value=>value==='empty'||typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const validTurns=turns=>Array.isArray(turns)&&turns.length<=MAX_TURNS&&turns.length%2===0&&turns.every((t,i)=>t&&t.role===(i%2?'assistant':'user')&&validText(t.content));
function accountDirectory(directory,index,profile){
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
  if(value?.version!==1||!validRevision(value.revision)||!validTurns(value.turns)||Buffer.byteLength(JSON.stringify(value.turns))>MAX_BYTES)throw Error('Invalid local ChatGPT conversation history.');
  return value;
 }
 async function write(turns){
  await mkdir(folder,{recursive:true,mode:0o700});
  const value={version:1,revision:randomUUID(),turns};await writeLocalJSON(path,value);return value;
 }
 return {
  async input(prompt){
   if(!validText(prompt))throw Error('Invalid ChatGPT message.');
   const {revision,turns}=await read();
   // Keep the newest complete turns inside the existing local input budget.
   const message={role:'user',content:prompt};
   const sizes=turns.map(t=>Buffer.byteLength(JSON.stringify(t))+1);
   let size=2+Buffer.byteLength(JSON.stringify(message))+sizes.reduce((a,b)=>a+b,0),start=0;
   while(start<turns.length&&(turns.length-start>=MAX_TURNS||size>MAX_BYTES)){size-=sizes[start]+sizes[start+1];start+=2;}
   return {revision,input:[...turns.slice(start),message]};
  },
  async accept(revision,prompt,text){
   if(!validRevision(revision)||!validText(prompt)||!validText(text))throw Error('Invalid ChatGPT message.');
   const current=await read();
   if(current.revision!==revision)throw Error('ChatGPT conversation changed in another editor. Message not added to context.');
   const turns=[...current.turns,{role:'user',content:prompt},{role:'assistant',content:text}];
   const sizes=turns.map(t=>Buffer.byteLength(JSON.stringify(t))+1);
   let size=1+sizes.reduce((a,b)=>a+b,0),start=0;
   while(start<turns.length-2&&(turns.length-start>MAX_TURNS||size>MAX_BYTES)){size-=sizes[start]+sizes[start+1];start+=2;}
   if(size>MAX_BYTES)throw Error('ChatGPT conversation message exceeds the local history limit.');
   await write(turns.slice(start));
  },
  async reset(){await write([]);}
 };
}
export async function removeAccountConversations(directory,index,profile){
 if(profile?.subject)await rm(accountDirectory(directory,index,profile),{recursive:true,force:true});
}
