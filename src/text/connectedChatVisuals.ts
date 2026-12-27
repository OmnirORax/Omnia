import {inherited} from '../core/lattice.ts';
import type {Origin,World} from '../core/model.ts';
import {connectedChat,contextSelection,type ContextRange} from './connectedChat.ts';
import {plainNodeText} from './model.ts';

export type ConnectedSourceIndicator={
 origin:Origin;
 inclusion:'included'|'partial'|'excluded';
 cacheTtl?:'30m'|'12h';
 stale:boolean;
};
export type ConnectedChatIndicators={sources:ConnectedSourceIndicator[];frozen:boolean};

const id=(origin:Origin)=>JSON.stringify(origin);

/** Read-only world-level status. It reads the authored Delta records directly:
 * no synchronization, mutation, storage, listeners or per-frame work. */
export function connectedChatIndicators(world:World,origin:Origin):ConnectedChatIndicators|undefined{
 const connected=connectedChat(world,origin);
 if(!connected?.delta)return undefined;
 let entries;
 try{entries=(connected.delta.text?.content??[]).join('').split('\n').filter(Boolean).map(line=>JSON.parse(line));}
 catch{return undefined;}
 const snapshots=new Map<string,string>(),cache=new Map<string,'30m'|'12h'>();
 for(const entry of entries){
  if(entry.kind==='snapshot'){
   if(typeof entry.node!=='string'||typeof entry.text!=='string')return undefined;
   snapshots.set(entry.node,entry.text);
   if(entry.cacheTtl==='30m'||entry.cacheTtl==='12h')cache.set(entry.node,entry.cacheTtl);
   else cache.delete(entry.node);
  }else if(entry.kind==='patch'){
   const before=snapshots.get(entry.node);
   if(before===undefined||!Number.isSafeInteger(entry.at)||entry.at<0||typeof entry.removed!=='string'||typeof entry.added!=='string'||before.slice(entry.at,entry.at+entry.removed.length)!==entry.removed)return undefined;
   snapshots.set(entry.node,before.slice(0,entry.at)+entry.added+before.slice(entry.at+entry.removed.length));
  }
 }
 const labels=new Map(world.nodes.map(node=>[id(node.origin),node.label]));
 const sources=connected.sources.map(({node,enabled})=>{
  const key=id(node.origin),full=plainNodeText(inherited(node,world).text??{version:1,content:[]},reference=>labels.get(reference));
  let ranges:ContextRange[]|undefined;
  try{ranges=contextSelection(world,origin,node.origin);}catch{return {origin:node.origin,inclusion:(enabled?'partial':'excluded') as ConnectedSourceIndicator['inclusion'],cacheTtl:cache.get(key),stale:enabled};}
  const selected=ranges===undefined?full:ranges.map(range=>full.slice(range.from,range.to)).join('\n\n');
  const snapshot=snapshots.get(key);
  return {
   origin:node.origin,
   inclusion:(!enabled?'excluded':ranges!==undefined&&selected.length<full.length?'partial':'included') as ConnectedSourceIndicator['inclusion'],
   ...(cache.has(key)?{cacheTtl:cache.get(key)}:{}),
   stale:enabled&&(snapshot===undefined||snapshot!==selected)
  };
 });
 return {sources,frozen:connected.frozen};
}
