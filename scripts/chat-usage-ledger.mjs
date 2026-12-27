import {createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {accountDirectory} from './document-chat-history.mjs';
import {writeLocalJSON} from './chatgpt-local.mjs';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const metrics=['input','output','cached','reasoning','cacheWrite'];
const empty=()=>({requests:0,missingUsage:0,knownCost:0,unknownCosts:0,tokens:{},reported:{}});
const count=v=>Number.isSafeInteger(v)&&v>=0;
function add(total,usage,cost,api){
 total.requests++;
 if(!usage)total.missingUsage++;
 for(const key of metrics)if(count(usage?.[key])){
  total.tokens[key]=(total.tokens[key]??0)+usage[key];
  total.reported[key]=(total.reported[key]??0)+1;
 }
 if(api){if(typeof cost==='number'&&Number.isFinite(cost)&&cost>=0)total.knownCost+=cost;else total.unknownCosts++;}
}
// One aggregate file per saved connection; no prompts, replies, keys or raw node identities.
// Bounds per-account storage; additional nodes still contribute to the account totals.
export async function usageLedger(directory,index,profile){
 const folder=accountDirectory(directory,index,profile),path=join(folder,'usage.json');
 let state;
 try{state=JSON.parse(await readFile(path,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;state={version:1,account:empty(),nodes:{}};}
 if(state.version!==1||!state.account||!state.nodes||Array.isArray(state.nodes))throw Error('Invalid local usage ledger.');
 const api=profile.provider==='api';
 let dirty=false;
 return {
  record(document,usage,cost){
   add(state.account,usage,cost,api);
   if(document){
    const id=hash(document);
    if(state.nodes[id]||Object.keys(state.nodes).length<2048)add(state.nodes[id]??=empty(),usage,cost,api);
   }
   dirty=true;
  },
  summary(document){
   const id=hash(document);
   return {account:state.account,node:state.nodes[id]??empty(),nodeTracked:!!state.nodes[id]||Object.keys(state.nodes).length<2048};
  },
  async save(){if(dirty){await mkdir(folder,{recursive:true,mode:0o700});await writeLocalJSON(path,state);dirty=false;}}
 };
}

// Compare whole leading messages only. This is local evidence of unchanged
// request input, not a provider cache hit. Keep only a small bounded digest set.
export function prefixTracker(){
 const entries=new Map();
 function key(subject,document){return hash([subject,document]);}
 function sample(input){return input.slice(0,256).map(message=>hash(message));}
 return {
  compare(subject,document,settings,input){
   const previous=entries.get(key(subject,document));
   if(!previous)return {available:false};
   const next=sample(input);
   let matching=0;
   while(matching<next.length&&matching<previous.messages.length&&next[matching]===previous.messages[matching])matching++;
   return {available:true,matching,previous:previous.messages.length,current:next.length,settingsChanged:previous.settings!==hash(settings),sampleLimited:input.length>256||previous.limited};
  },
  remember(subject,document,settings,input){
   const id=key(subject,document);entries.delete(id);
   entries.set(id,{settings:hash(settings),messages:sample(input),limited:input.length>256,subject});
   if(entries.size>32)entries.delete(entries.keys().next().value);
  },
  remove(subject){for(const [id,value] of entries)if(value.subject===subject)entries.delete(id);}
 };
}
