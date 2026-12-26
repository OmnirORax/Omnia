// Local conversation state, separate from workspace JSON and credentials.
// The transport holds the existing local store lock around these operations.
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {writeLocalJSON} from './chatgpt-local.mjs';

const MAX_BYTES=1000000,MAX_STORAGE=16000000,MAX_TEXT=200000;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const validDocument=value=>Array.isArray(value)&&value.length===4&&value.every(Number.isFinite);
export const validText=value=>typeof value==='string'&&value.length<=MAX_TEXT&&Boolean(value.trim());
const validRevision=value=>value==='empty'||typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const validTurns=turns=>Array.isArray(turns)&&turns.every(t=>t&&['user','assistant'].includes(t.role)&&typeof t.content==='string'&&Boolean(t.content.trim()));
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
  if(value?.version!==1||!validRevision(value.revision)||!validTurns(value.turns)||Buffer.byteLength(JSON.stringify(value.turns))>MAX_STORAGE)throw Error('Invalid local ChatGPT conversation history.');
  return value;
 }
 async function write(turns,branches=[]){
  await mkdir(folder,{recursive:true,mode:0o700});
  const value={version:1,revision:randomUUID(),turns,branches};await writeLocalJSON(path,value);return value;
 }
 return {
  async input(prompt,position){
   if(!validText(prompt))throw Error('Invalid ChatGPT message.');
   const current=await read();
   const {revision}=current;
   if(position!==undefined&&(!Number.isInteger(position)||position<0||position>=current.turns.length))throw Error('Invalid ChatGPT message.');
   const turns=position===undefined?current.turns:current.turns.slice(0,position);
   // Bound inference input independently of the full editable transcript.
   const message={role:'user',content:prompt};
   let remaining=MAX_BYTES-2-Buffer.byteLength(JSON.stringify(message)),start=turns.length;
   const selected=[];
   for(let i=turns.length-1;i>=0;i--){
    const turn=turns[i],size=Buffer.byteLength(JSON.stringify(turn))+1;
    if(size<=remaining){selected.unshift(turn);remaining-=size;start=i;continue;}
    if(remaining>128){
     let lo=0,hi=turn.content.length;
     while(lo<hi){const mid=Math.ceil((lo+hi)/2);const part={role:turn.role,content:turn.content.slice(-mid)};if(Buffer.byteLength(JSON.stringify(part))+1<=remaining)lo=mid;else hi=mid-1;}
     if(lo)selected.unshift({role:turn.role,content:turn.content.slice(-lo)});
    }
    break;
   }
   return {revision,input:[...selected,message],omitted:start};
  },
  async accept(revision,prompt,text,position){
   if(!validRevision(revision)||!validText(prompt)||!validText(text))throw Error('Invalid ChatGPT message.');
   const current=await read();
   if(current.revision!==revision)throw Error('ChatGPT conversation changed in another editor. Message not added to context.');
   if(position!==undefined&&(!Number.isInteger(position)||position<0||position>=current.turns.length))throw Error('Invalid ChatGPT message.');
   const branches=Array.isArray(current.branches)?current.branches:[];
   if(position!==undefined)branches.push({id:randomUUID(),turns:current.turns});
   const turns=[...(position===undefined?current.turns:current.turns.slice(0,position)),{role:'user',content:prompt},{role:'assistant',content:text}];
   if(Buffer.byteLength(JSON.stringify(turns))>MAX_STORAGE)throw Error('ChatGPT conversation message exceeds the local history limit.');
   await write(turns,branches.slice(-8));
  },
  async sync(turns){if(!validTurns(turns)||Buffer.byteLength(JSON.stringify(turns))>MAX_STORAGE)throw Error('Invalid ChatGPT message.');const current=await read();if(JSON.stringify(current.turns)!==JSON.stringify(turns))await write(turns,current.branches??[]);},
  async inspect(){const current=await read();return {revision:current.revision,turns:current.turns,branches:(current.branches??[]).map(b=>({id:b.id,preview:b.turns[0]?.content?.slice(0,80)??'Conversation'}))};},
  async switchBranch(id){const current=await read();const branches=current.branches??[];const branch=branches.find(b=>b.id===id);if(!branch||!validTurns(branch.turns))throw Error('Invalid ChatGPT message.');await write(branch.turns,[...branches.filter(b=>b.id!==id),{id:randomUUID(),turns:current.turns}].slice(-8));},
  async reset(){await write([]);}
 };
}
export async function removeAccountConversations(directory,index,profile){
 if(profile?.subject)await rm(accountDirectory(directory,index,profile),{recursive:true,force:true});
}
