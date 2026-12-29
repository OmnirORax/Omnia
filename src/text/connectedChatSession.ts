import {proposalRange,type EditProposal,type SourceCoverage} from './connectedChat.ts';
import type {Origin} from '../core/model.ts';

const id=(origin:Origin)=>JSON.stringify(origin);
export type ReviewItem={id:number;owner:Origin;proposal:EditProposal};
export type LinkedFocus={kind:'review';item:ReviewItem}|{kind:'context';source:SourceCoverage}|{kind:'select-context';owner:Origin};
/** Pending reviews stay local. Last-request context is session-only. */
type ReviewStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const REVIEW_KEY='omnium.ai-reviews.1';
const REVIEW_LIMIT=1_000_000;
export function createConnectedChatSession(storage?:ReviewStorage,belongs:(item:ReviewItem)=>boolean=()=>true){
 let serial=0;
 const pending=new Map<number,ReviewItem>(),contexts=new Map<string,readonly SourceCoverage[]>();
 try{
  const saved=storage?.getItem(REVIEW_KEY);
  if(saved&&saved.length<=REVIEW_LIMIT){
   const items:unknown=JSON.parse(saved);
   if(Array.isArray(items))for(const item of items.slice(0,100)){
    if(!item||!Number.isSafeInteger(item.id)||item.id<=0||!item.owner||!item.proposal||
     !['node','old','replacement','expected'].every(key=>typeof item.proposal[key]==='string')||!belongs(item))continue;
    pending.set(item.id,item);serial=Math.max(serial,item.id);
   }
  }
 }catch{/* Reviews remain available for the current session when storage is unavailable. */}
 function persist(){
  if(!storage)return;
  try{
   const items:ReviewItem[]=[];
   let size=2;
   for(const item of [...pending.values()].reverse()){
    size+=JSON.stringify(item).length+1;
    if(size>REVIEW_LIMIT)break;
    items.push(item);
   }
   if(items.length)storage.setItem(REVIEW_KEY,JSON.stringify(items.reverse()));
   else storage.removeItem(REVIEW_KEY);
  }catch{/* Preserve the in-memory queue if local storage is full or disabled. */}
 }
 const listeners=new Map<string,Set<()=>void>>(),allListeners=new Set<()=>void>();
 function notify(keys:Iterable<string>,notifyAll=true){
  for(const key of new Set(keys))for(const listener of listeners.get(key)??[])listener();
  if(notifyAll)for(const listener of allListeners)listener();
 }
 const ownerItems=(origin:Origin)=>[...pending.values()].filter(item=>id(item.owner)===id(origin));
 return {
  forOwner:ownerItems,
  forConnection(owner:Origin,source:Origin){const key=id(source);return ownerItems(owner).filter(item=>item.proposal.node===key);},
  forSource(origin:Origin){const key=id(origin);return [...pending.values()].filter(item=>item.proposal.node===key);},
  subscribe(origin:Origin,listener:()=>void){
   const key=id(origin),group=listeners.get(key)??new Set<()=>void>();listeners.set(key,group);group.add(listener);
   return ()=>{group.delete(listener);if(!group.size)listeners.delete(key);};
  },
  subscribeAll(listener:()=>void){allListeners.add(listener);return ()=>allListeners.delete(listener);},
  publish(origin:Origin,proposals:EditProposal[]){
   const keys=[id(origin)];let count=ownerItems(origin).length,omitted=0;
   for(const proposal of proposals){
    if(ownerItems(origin).some(item=>item.proposal.node===proposal.node&&item.proposal.expected===proposal.expected&&item.proposal.old===proposal.old&&item.proposal.replacement===proposal.replacement))continue;
    if(count>=20||pending.size>=100){omitted++;continue;}
    const item={id:++serial,owner:origin,proposal};pending.set(item.id,item);count++;keys.push(proposal.node);
   }
   if(keys.length>1){persist();notify(keys);}
   return omitted;
  },
  resolve(number:number,apply?:(item:ReviewItem)=>string){
   const item=pending.get(number);if(!item)return;
   // The caller commits through the normal workspace store before removing
   // the review. A failed or stale write leaves the proposal available.
   const next=apply?.(item),keys=[id(item.owner),item.proposal.node];
   pending.delete(number);
   if(next!==undefined){
    const accepted=proposalRange(item.proposal,item.proposal.expected);
    if(accepted)for(const other of pending.values()){
     if(other.proposal.node!==item.proposal.node||other.proposal.expected!==item.proposal.expected)continue;
     // Rebase only disjoint anchors through this known accepted edit. Any
     // unrelated/manual changes or overlapping edits remain stale.
     const start=other.proposal.expected.indexOf(other.proposal.old),end=start+other.proposal.old.length;
     if(!other.proposal.old||start<0||!(end<=accepted.from||start>=accepted.to))continue;
     const rebased={...other.proposal,expected:next};
     if(!proposalRange(rebased,next))continue;
     pending.set(other.id,{...other,proposal:rebased});keys.push(id(other.owner));
    }
   }
   persist();notify(keys);
  },
  context(origin:Origin){return contexts.get(id(origin));},
  publishContext(origin:Origin,coverage:readonly SourceCoverage[]){
   const key=id(origin);contexts.delete(key);contexts.set(key,coverage);
   if(contexts.size>32){const first=contexts.keys().next().value;if(first!==undefined){contexts.delete(first);notify([first],false);}}
   notify([key],false);
  },
  clear(){if(!pending.size&&!contexts.size)return;pending.clear();contexts.clear();persist();notify(listeners.keys());}
 };
}
