import {universalHistory} from '../core/universalHistory.ts';
import {queueImageDeletion,restoreImageDeletions} from '../cloud/imageDeletions.ts';
import {IMAGE_ID} from './imageIdentity.ts';
import type {StatePatch} from '../composer/runtime/ui/statePatches.ts';
const slot='omnium.scene.deleted.1',owner='scene-images',limit=100*1024*1024;
export type ImageTrashState=Record<string,number>;
const bytes=(state:ImageTrashState)=>Object.values(state).reduce((a,b)=>a+b,0);
// Assignments and node creation/removal can also replay a now-missing image.
function expiredReference(path:string[],value:unknown,ids:ReadonlySet<string>):boolean{
 const known=(id:unknown)=>typeof id==='string'&&ids.has(id);
 const member=(object:unknown,key:string)=>object&&typeof object==='object'?(object as Record<string,unknown>)[key]:undefined;
 const nodes=(value:unknown)=>!!value&&typeof value==='object'&&Object.values(value).some(node=>known(member(node,'scene')));
 if(!path.length)return known(member(member(value,'scene'),'image'))||nodes(member(value,'nodes'));
 if(path[0]==='scene')return path.length===1?known(member(value,'image')):path.length===2&&path[1]==='image'&&known(value);
 if(path[0]==='nodes')return path.length===1?nodes(value):path.length===2?known(member(value,'scene')):path.length===3&&path[2]==='scene'&&known(value);
 return false;
}
function expiredPatch(target:string,patch:StatePatch,ids:ReadonlySet<string>){
 return target===owner?(!patch.path.length||ids.has(patch.path[0])):target==='workspace'&&(expiredReference(patch.path,patch.before,ids)||expiredReference(patch.path,patch.after,ids));
}
export function createImageTrash(storage:Pick<Storage,'getItem'|'setItem'>,history:typeof universalHistory,onRestore:(ids:string[])=>void,onDelete:(id:string)=>void){
 let state:ImageTrashState=JSON.parse(storage.getItem(slot)??'{}');const previous=Object.keys(state);state={};storage.setItem(slot,'{}');
 // Expired IDs remain hidden and persisted until their disk cleanup succeeds.
 const finalized:ImageTrashState={},purged=new Set<string>();
 const listeners=new Set<()=>void>();
 const persist=(next:ImageTrashState)=>storage.setItem(slot,JSON.stringify({...finalized,...next}));
 const notify=()=>{for(const fn of listeners)fn();};
 // Historical local aliases were never valid shared asset identities. Keep them undoable locally.
 const write=(next:ImageTrashState)=>{persist(next);const restored=Object.keys(state).filter(id=>!(id in next)),removed=Object.keys(next).filter(id=>!(id in state));if(restored.length)onRestore(restored);for(const id of removed)if(IMAGE_ID.test(id))onDelete(id);state=next;notify();};
 // The physical image library is shared across branches, not a branchable value.
 history.register(owner,{read:()=>state,write,branch:false});
 return {
  previous,has:(id:string)=>id in state||id in finalized||purged.has(id),isFinalized:(id:string)=>id in finalized,get bytes(){return bytes(state);},
  subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  restore(ids:readonly string[]){if(!ids.some(id=>id in state||id in finalized||purged.has(id)))return;const next={...state},reimported=ids.filter(id=>id in finalized||purged.has(id));for(const id of ids){delete next[id];delete finalized[id];purged.delete(id);}write(next);if(reimported.length)onRestore(reimported);},
  // A list request may still hold metadata from before the disk transaction.
  // Finalizing must never turn a deletion into visibility; only reimport can.
  cleaned(ids:readonly string[]){for(const id of ids)if(id in finalized){purged.add(id);delete finalized[id];}persist(state);},
  remove(id:string,size:number,after?:()=>void){
   if(id in state||id in finalized||purged.has(id))return [];
   if(size>limit)throw Error('Image exceeds undo storage limit.');
   const before=state;
   history.transaction(()=>{try{write({...state,[id]:size});history.record(owner,before,state,['settings'],['omnium']);after?.();}catch(error){write(before);throw error;}});
   let total=bytes(state);const expired:string[]=[];
   if(total>limit){
    const next={...state};
    for(const [old,size] of Object.entries(state)){if(total<=limit)break;finalized[old]=size;delete next[old];expired.push(old);total-=size;}
    // The persisted union is unchanged; do not cancel pending shared deletions.
    state=next;const ids=new Set(expired);history.discard((target,patch)=>expiredPatch(target,patch,ids));
   }
   return expired;
  }
 };
}
let shared:ReturnType<typeof createImageTrash>|undefined;
export const imageTrash=()=>shared??=createImageTrash(localStorage,universalHistory,restoreImageDeletions,queueImageDeletion);
