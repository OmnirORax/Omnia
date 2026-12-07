import {sameValue} from '../valueEquality.ts';
import {diff,atPath,put,hasPatchParent,type StatePatch} from './statePatches.ts';

/** Enrolled data owners expose stable, validated JSON state, not DOM or session state. */
export type BranchAdapter={read:()=>unknown;validate:(value:any)=>void;write:(value:any)=>void};
type OwnerChanges={owner:string;patches:StatePatch[]};
type Branch={id:string;name:string;changes:OwnerChanges[]};
export type BranchConflict={owner:string;path:string[];before:unknown;current:unknown;after:unknown};
export type BranchWrite={owner:string;adapter:BranchAdapter;before:unknown;after:unknown};
type State=Map<string,unknown>;
type Storage=Pick<globalThis.Storage,'getItem'|'setItem'>;
const SLOT='omnium.state-branches.1';
const clone=<T>(value:T):T=>structuredClone(value);
const safePath=(path:unknown):path is string[]=>Array.isArray(path)&&path.every(k=>typeof k==='string'&&k!=='__proto__'&&k!=='constructor'&&k!=='prototype');

/** Main is parked only during checkout. Inactive branches retain deltas, not full worlds. */
export function createStateBranches(host:{switchScope:(id:string|null)=>void;removeScope?:(id:string)=>void;merge:(writes:BranchWrite[])=>void;beforeSwitch?:()=>void}){
 const adapters=new Map<string,BranchAdapter>(),listeners=new Set<()=>void>(),library=new Map<string,Branch>();
 let active:string|null=null,main:State|undefined,checkoutBase:State|undefined,transitioning=false,nextId=1;
 let storage:Storage|undefined,timer:ReturnType<typeof setTimeout>|undefined,message='';
 const notify=()=>{for(const listener of listeners)listener();};
 const read=():State=>new Map([...adapters].map(([owner,a])=>[owner,a.read()]));
 function saveActive(){
  if(!active||!checkoutBase)return;
  const branch=library.get(active)!;
  const changes:OwnerChanges[]=[];
  for(const [owner,adapter]of adapters){
   if(!checkoutBase.has(owner))continue;
   const patches=diff(checkoutBase.get(owner),adapter.read());
   if(patches.length)changes.push({owner,patches:clone(patches)});
  }
  branch.changes=changes;
 }
 function persist(){
  if(!storage)return !message;
  try{storage.setItem(SLOT,JSON.stringify({version:1,nextId,branches:[...library.values()]}));message='';return true;}
  catch{message='Branch storage is full or unavailable. Changes remain in this tab.';return false;}
 }
 function flush(){
  if(timer!==undefined){clearTimeout(timer);timer=undefined;}
  saveActive();const saved=persist();notify();return saved;
 }
 function changed(){
  if(!active||transitioning)return;
  if(timer!==undefined)clearTimeout(timer);
  // Only committed edits schedule a save, not pointer-preview frames.
  timer=setTimeout(()=>{timer=undefined;flush();},700);
 }
 function plan(base:State,branch:Branch,allowConflicts:boolean){
  const values=new Map(base),conflicts:BranchConflict[]=[];
  for(const change of branch.changes){
   const adapter=adapters.get(change.owner);
   if(!adapter||!base.has(change.owner))throw Error('Branch owner is unavailable: '+change.owner);
   const original=base.get(change.owner);let value=original;
   for(const patch of change.patches){
    if(!safePath(patch.path)||!hasPatchParent(original,patch.path))throw Error('Branch target is no longer available: '+[change.owner,...patch.path].join(' / '));
    const current=atPath(original,patch.path);
    if(!sameValue(current,patch.before)&&!sameValue(current,patch.after))conflicts.push({owner:change.owner,path:patch.path,before:patch.before,current,after:patch.after});
    value=put(value,patch.path,clone(patch.after));
   }
   values.set(change.owner,value);
  }
  if(conflicts.length&&!allowConflicts)return {values,conflicts};
  for(const {owner}of branch.changes){const value=values.get(owner);if(!sameValue(base.get(owner),value))adapters.get(owner)!.validate(clone(value));}
  return {values,conflicts};
 }
 function writesTo(values:State):BranchWrite[]{
  const writes:BranchWrite[]=[];
  for(const [owner,after]of values){
   const adapter=adapters.get(owner)!;const before=adapter.read();
   if(!sameValue(before,after))writes.push({owner,adapter,before,after});
  }
  return writes;
 }
 function switchTo(id:string|null){
  if(id===active)return;
  if(id!==null&&!library.has(id))throw Error('Saved branch not found.');
  host.beforeSwitch?.();
  saveActive();
  const previous=active,parked=main??read(),target=id===null?undefined:library.get(id)!;
  const values=target?plan(parked,target,true).values:parked;
  // Reverse the retained patches only in the comparison base. This preserves
  // a saved delta even when Main already happens to contain its chosen value.
  const base=target?new Map(values):undefined;
  if(target&&base)for(const {owner,patches}of target.changes){
   let value=base.get(owner);for(const patch of patches)value=put(value,patch.path,clone(patch.before));base.set(owner,value);
  }
  const writes=writesTo(values),applied:BranchWrite[]=[];
  transitioning=true;active=id;
  try{
   for(const w of writes){w.adapter.write(clone(w.after));applied.push(w);}
   host.switchScope(id);
   main=id===null?undefined:parked;checkoutBase=base;
  }catch(error){
   active=previous;
   for(const w of applied.reverse())try{w.adapter.write(clone(w.before));}catch{/* Preserve the original failure. */}
   throw error;
  }finally{transitioning=false;}
  flush();
 }
 return {
  get active(){return active;},get transitioning(){return transitioning;},get message(){return message;},
  get list(){return [...library.values()].map(({id,name,changes})=>({id,name,count:changes.reduce((n,c)=>n+c.patches.length,0)}));},
  subscribe(listener:()=>void){listeners.add(listener);return()=>listeners.delete(listener);},
  register(owner:string,adapter:BranchAdapter){
   if(active)throw Error('Register branch owners before checking out a branch.');
   adapters.set(owner,adapter);
   return()=>{if(adapters.get(owner)===adapter&&!active)adapters.delete(owner);};
  },
  attachStorage(value:Storage){
   if(active)throw Error('Return to Main before loading saved branches.');
   storage=value;
   try{
    const raw=storage.getItem(SLOT);if(raw===null)return;
    const parsed=JSON.parse(raw);
    if(parsed?.version!==1||!Array.isArray(parsed.branches)||!Number.isSafeInteger(parsed.nextId)||parsed.nextId<1)throw Error('Invalid branch library.');
    const restored=new Map<string,Branch>();
    for(const branch of parsed.branches){
     if(!branch||typeof branch.id!=='string'||!/^b[1-9][0-9]*$/.test(branch.id)||restored.has(branch.id)||typeof branch.name!=='string'||!branch.name.trim()||!Array.isArray(branch.changes))throw Error('Invalid saved branch.');
     const owners=new Set<string>();
     for(const change of branch.changes){
      if(!change||typeof change.owner!=='string'||owners.has(change.owner)||!Array.isArray(change.patches)||change.patches.some((p:any)=>!p||!safePath(p.path)))throw Error('Invalid branch delta.');
      owners.add(change.owner);
     }
     restored.set(branch.id,branch);
    }
    library.clear();for(const [id,b]of restored)library.set(id,b);
    nextId=Math.max(parsed.nextId,...[...restored.keys()].map(id=>Number(id.slice(1))+1));
    message='';notify();
   }catch{message='Saved branch library could not be read. It has not been overwritten.';storage=undefined;notify();}
  },
  changed,flush,
  create(name?:string){
   saveActive();const id='b'+nextId++,label=name?.trim()||'Branch '+id.slice(1);
   const branch:Branch={id,name:label,changes:active?clone(library.get(active)!.changes):[]};
   library.set(id,branch);
   try{switchTo(id);}catch(error){library.delete(id);throw error;}
   return id;
  },
  switchTo,
  rename(id:string,name:string){const b=library.get(id);if(!b)throw Error('Saved branch not found.');if(!name.trim())return;b.name=name.trim();flush();},
  remove(id:string){if(active===id)switchTo(null);library.delete(id);host.removeScope?.(id);flush();},
  conflicts(id:string=active??''){
   saveActive();const b=library.get(id);if(!b)throw Error('Saved branch not found.');
   return plan(main??read(),b,false).conflicts;
  },
  merge(id:string=active??'',overwrite=false){
   host.beforeSwitch?.();saveActive();const b=library.get(id);if(!b)throw Error('Saved branch not found.');
   const result=plan(main??read(),b,overwrite);
   if(result.conflicts.length&&!overwrite)throw Error('Main has overlapping changes. Choose whether to use the branch values.');
   if(active)switchTo(null);
   host.merge(writesTo(result.values));
   flush();
  },
 };
}
export type StateBranches=ReturnType<typeof createStateBranches>;
