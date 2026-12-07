import {sameValue} from '../valueEquality.ts';
import {diff,atPath,put,hasPatchParent,type StatePatch} from './statePatches.ts';

/** Enrolled data owners expose stable, validated JSON state, not DOM or session state. */
export type BranchAdapter={read:()=>unknown;validate:(value:any)=>void;write:(value:any)=>void};
type SavedPatch=StatePatch&{disabled?:boolean};
type OwnerChanges={owner:string;patches:SavedPatch[]};
type Branch={id:string;name:string;changes:OwnerChanges[]};
export type BranchConflict={key:string;owner:string;path:string[];before:unknown;current:unknown;after:unknown};
export type BranchChoice='main'|'branch';
export type BranchChoices=Readonly<Record<string,BranchChoice>>;
export type BranchDelta=BranchConflict&{disabled:boolean;status:'ready'|'conflict'|'applied'|'skipped'|'disabled';reason?:string};
const patchKey=(owner:string,path:readonly string[])=>JSON.stringify([owner,...path]);
const prefix=(a:readonly string[],b:readonly string[])=>a.length<=b.length&&a.every((v,i)=>v===b[i]);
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
 /** Compare only edits made since the last projection, retaining invisible deltas. */
 function saveActive(){
  if(!active||!checkoutBase||transitioning)return;
  const branch=library.get(active)!;
  for(const [owner,adapter]of adapters){
   if(!checkoutBase.has(owner))continue;
   const previous=checkoutBase.get(owner),current=adapter.read(),edits=diff(previous,current);
   if(!edits.length)continue;
   let change=branch.changes.find(c=>c.owner===owner);
   if(!change){change={owner,patches:[]};branch.changes.push(change);}
   for(const edit of edits){
    const ancestor=change.patches.find(p=>prefix(p.path,edit.path));
    if(ancestor){
     const tail=edit.path.slice(ancestor.path.length);
     ancestor.after=clone(tail.length?put(ancestor.after,tail,edit.after):edit.after);
     delete ancestor.disabled;
     if(sameValue(ancestor.before,ancestor.after))change.patches=change.patches.filter(p=>p!==ancestor);
    }else{
     const descendants=change.patches.filter(p=>prefix(edit.path,p.path));
     let original=edit.before;
     for(const p of descendants)original=put(original,p.path.slice(edit.path.length),clone(p.before));
     change.patches=change.patches.filter(p=>!descendants.includes(p));
     if(!sameValue(original,edit.after))change.patches.push({path:edit.path,before:clone(original),after:clone(edit.after)});
    }
   }
   checkoutBase.set(owner,current);
  }
  branch.changes=branch.changes.filter(c=>c.patches.length);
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
 function plan(base:State,branch:Branch,choices:BranchChoices={},preview=false){
  const values=new Map(base),conflicts:BranchConflict[]=[],deltas:BranchDelta[]=[];
  for(const change of branch.changes){
   const adapter=adapters.get(change.owner),original=base.get(change.owner);
   let value=original;
   const candidates:{patch:SavedPatch;delta:BranchDelta}[]=[];
   for(const patch of change.patches){
    const current=atPath(original,patch.path);
    const delta:BranchDelta={key:patchKey(change.owner,patch.path),owner:change.owner,path:patch.path,before:patch.before,current,after:patch.after,disabled:!!patch.disabled,status:'ready'};
    deltas.push(delta);
    if(patch.disabled){delta.status='disabled';continue;}
    if(!adapter||!base.has(change.owner)||!safePath(patch.path)||!hasPatchParent(original,patch.path)){
     delta.status='skipped';delta.reason='Target is unavailable';continue;
    }
    if(sameValue(current,patch.after)){delta.status='applied';continue;}
    // An existing value which has disappeared is not recreated by a stale patch.
    if(current===undefined&&patch.before!==undefined&&patch.after!==undefined){delta.status='skipped';delta.reason='Original target no longer exists';continue;}
    if(!sameValue(current,patch.before)){
     delta.status='conflict';conflicts.push(delta);
     if(!preview&&choices[delta.key]!=='branch')continue;
    }
    candidates.push({patch,delta});
   }
   if(!adapter||!candidates.length)continue;
   const apply=(start:unknown,group:typeof candidates)=>{
    let next=start;
    for(const {patch}of group)next=put(next,patch.path,clone(patch.after));
    adapter.validate(clone(next));
    return next;
   };
   // First validate the complete set, so mutually dependent edits stay together.
   // If invalid, isolate rejected batches, then retry pending batches after other
   // applicable changes have landed. Never commit an invalid intermediate state.
   let pending=candidates;
   while(pending.length){
    const rejected:typeof candidates=[];let progress=false;
    const attempt=(group:typeof candidates)=>{
     if(!group.length)return;
     try{value=apply(value,group);for(const {delta}of group)delete delta.reason;progress=true;}
     catch(error){
      if(group.length===1){const item=group[0];item.delta.reason=error instanceof Error?error.message:String(error);rejected.push(item);return;}
      let depth=0;while(group.every(x=>x.patch.path.length>depth&&x.patch.path[depth]===group[0].patch.path[depth]))depth++;
      const groups=new Map<string,typeof candidates>();
      for(const item of group){const key=item.patch.path[depth]??'';const list=groups.get(key)??[];list.push(item);groups.set(key,list);}
      if(groups.size>1)for(const list of groups.values())attempt(list);
      else{const middle=Math.ceil(group.length/2);attempt(group.slice(0,middle));attempt(group.slice(middle));}
     }
    };
    attempt(pending);
    if(!rejected.length)break;
    if(!progress){for(const {delta}of rejected){delta.status='skipped';const index=conflicts.findIndex(c=>c.key===delta.key);if(index>=0)conflicts.splice(index,1);}break;}
    pending=rejected;
   }
   values.set(change.owner,value);
  }
  return {values,conflicts,deltas};
 }
 function writesTo(values:State):BranchWrite[]{
  const writes:BranchWrite[]=[];
  for(const [owner,after]of values){
   const adapter=adapters.get(owner);if(!adapter)continue;const before=adapter.read();
   if(!sameValue(before,after))writes.push({owner,adapter,before,after});
  }
  return writes;
 }
 function project(id:string|null,values:State,parked:State,changeScope:boolean){
  const previous=active,writes=writesTo(values),applied:BranchWrite[]=[];
  transitioning=true;active=id;
  try{
   for(const w of writes){applied.push(w);w.adapter.write(clone(w.after));}
   if(changeScope)host.switchScope(id);
   main=id===null?undefined:parked;
   checkoutBase=id===null?undefined:read();
  }catch(error){
   active=previous;
   for(const w of applied.reverse())try{w.adapter.write(clone(w.before));}catch{/* Preserve the original failure. */}
   throw error;
  }finally{transitioning=false;}
 }
 function switchTo(id:string|null){
  if(id===active)return;
  if(id!==null&&!library.has(id))throw Error('Saved branch not found.');
  host.beforeSwitch?.();saveActive();
  const parked=main??read(),target=id===null?undefined:library.get(id)!;
  project(id,target?plan(parked,target,{},true).values:parked,parked,true);
  flush();
 }
 function getBranch(id:string){const branch=library.get(id);if(!branch)throw Error('Saved branch not found.');return branch;}
 function editDeltas(id:string,keys:readonly string[],operation:'enable'|'disable'|'remove'|'extract',name?:string){
  host.beforeSwitch?.();saveActive();const branch=getBranch(id),selected=new Set(keys),previous=clone(branch.changes);
  let extracted:Branch|undefined;
  if(operation==='extract'){
   const changes=branch.changes.map(c=>({owner:c.owner,patches:c.patches.filter(p=>selected.has(patchKey(c.owner,p.path)))})).filter(c=>c.patches.length);
   if(!changes.length)return;
   const newId='b'+nextId++;extracted={id:newId,name:name?.trim()||'Branch '+newId.slice(1),changes:clone(changes)};library.set(newId,extracted);
  }
  try{
   for(const change of branch.changes){
    if(operation==='remove'||operation==='extract')change.patches=change.patches.filter(p=>!selected.has(patchKey(change.owner,p.path)));
    else for(const p of change.patches)if(selected.has(patchKey(change.owner,p.path))){if(operation==='disable')p.disabled=true;else delete p.disabled;}
   }
   branch.changes=branch.changes.filter(c=>c.patches.length);
   if(active===id&&main)project(id,plan(main,branch,{},true).values,main,false);
  }catch(error){branch.changes=previous;if(extracted)library.delete(extracted.id);throw error;}
  flush();return extracted?.id;
 }
 return {
  get active(){return active;},get transitioning(){return transitioning;},get message(){return message;},
  get list(){return [...library.values()].map(({id,name,changes})=>({id,name,count:changes.reduce((n,c)=>n+c.patches.length,0)}));},
  subscribe(listener:()=>void){listeners.add(listener);return()=>listeners.delete(listener);},
  register(owner:string,adapter:BranchAdapter){
   adapters.set(owner,adapter);
   // Late-mounted owners begin with their current authored value; unavailable
   // saved deltas remain in the library until their owner exists again.
   if(active&&main&&checkoutBase&&!main.has(owner)){const value=adapter.read();main.set(owner,value);checkoutBase.set(owner,value);}
   return()=>{if(adapters.get(owner)===adapter){saveActive();adapters.delete(owner);main?.delete(owner);checkoutBase?.delete(owner);}};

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
   host.beforeSwitch?.();saveActive();const id='b'+nextId++,label=name?.trim()||'Branch '+id.slice(1);
   const branch:Branch={id,name:label,changes:active?clone(library.get(active)!.changes):[]};
   library.set(id,branch);
   try{switchTo(id);}catch(error){library.delete(id);throw error;}
   return id;
  },
  switchTo,
  rename(id:string,name:string){const b=library.get(id);if(!b)throw Error('Saved branch not found.');if(!name.trim())return;b.name=name.trim();flush();},
  remove(id:string){if(active===id)switchTo(null);library.delete(id);host.removeScope?.(id);flush();},
  inspect(id:string=active??''){
   saveActive();return plan(main??read(),getBranch(id),{},true).deltas;
  },
  editDeltas,
  conflicts(id:string=active??''){
   saveActive();return plan(main??read(),getBranch(id),{},true).conflicts;
  },
  merge(id:string=active??'',choices:BranchChoices={}){
   host.beforeSwitch?.();saveActive();const b=getBranch(id),base=main??read();
   const preview=plan(base,b,{},true);
   if(preview.conflicts.some(c=>choices[c.key]!=='main'&&choices[c.key]!=='branch'))throw Error('Main has overlapping changes. Resolve each conflict first.');
   const result=plan(base,b,choices);
   if(active)switchTo(null);
   host.merge(writesTo(result.values));
   flush();
   return {skipped:result.deltas.filter(d=>d.status==='skipped'),keptMain:preview.conflicts.filter(c=>choices[c.key]==='main').length};
  },
 };
}
export type StateBranches=ReturnType<typeof createStateBranches>;
