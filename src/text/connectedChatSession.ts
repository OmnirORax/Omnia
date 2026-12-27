import {proposalRange,type EditProposal,type SourceCoverage} from './connectedChat.ts';
import type {Origin} from '../core/model.ts';

const id=(origin:Origin)=>JSON.stringify(origin);
export type ReviewItem={id:number;owner:Origin;proposal:EditProposal};
export type LinkedFocus={kind:'review';item:ReviewItem}|{kind:'context';source:SourceCoverage}|{kind:'select-context';owner:Origin};
/** Transient review and last-request context belong to the workspace session,
 * not to a particular open window or to the canonical source document. */
export function createConnectedChatSession(){
 let serial=0;
 const pending=new Map<number,ReviewItem>(),contexts=new Map<string,readonly SourceCoverage[]>();
 const listeners=new Map<string,Set<()=>void>>();
 function notify(keys:Iterable<string>){
  for(const key of new Set(keys))for(const listener of listeners.get(key)??[])listener();
 }
 const ownerItems=(origin:Origin)=>[...pending.values()].filter(item=>id(item.owner)===id(origin));
 return {
  forOwner:ownerItems,
  forSource(origin:Origin){const key=id(origin);return [...pending.values()].filter(item=>item.proposal.node===key);},
  subscribe(origin:Origin,listener:()=>void){
   const key=id(origin),group=listeners.get(key)??new Set<()=>void>();listeners.set(key,group);group.add(listener);
   return ()=>{group.delete(listener);if(!group.size)listeners.delete(key);};
  },
  publish(origin:Origin,proposals:EditProposal[]){
   const keys=[id(origin)];let count=ownerItems(origin).length,omitted=0;
   for(const proposal of proposals){
    if(ownerItems(origin).some(item=>item.proposal.node===proposal.node&&item.proposal.expected===proposal.expected&&item.proposal.old===proposal.old&&item.proposal.replacement===proposal.replacement))continue;
    if(count>=20||pending.size>=100){omitted++;continue;}
    const item={id:++serial,owner:origin,proposal};pending.set(item.id,item);count++;keys.push(proposal.node);
   }
   notify(keys);return omitted;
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
   notify(keys);
  },
  context(origin:Origin){return contexts.get(id(origin));},
  publishContext(origin:Origin,coverage:readonly SourceCoverage[]){
   const key=id(origin);contexts.delete(key);contexts.set(key,coverage);
   if(contexts.size>32){const first=contexts.keys().next().value;if(first!==undefined){contexts.delete(first);notify([first]);}}
   notify([key]);
  },
  clear(){pending.clear();contexts.clear();notify(listeners.keys());}
 };
}
