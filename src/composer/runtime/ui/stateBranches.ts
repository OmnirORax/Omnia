import {sameValue} from '../valueEquality.ts';
import {diff,atPath,put,hasPatchParent,type StatePatch} from './statePatches.ts';

/** Enrolled data owners expose stable, validated JSON state, not DOM or session state. */
export type BranchAdapter={immutable?:boolean;read:()=>unknown;validate:(value:any)=>void;write:(value:any)=>void;saveMain?:(value:any)=>void};
type SavedPatch=StatePatch&{disabled?:boolean};
type OwnerChanges={owner:string;patches:SavedPatch[]};
export type BranchBoundary={owner:string;path:string[]};
type Branch={id:string;name:string;changes:OwnerChanges[];boundary?:BranchBoundary[]};
export type BranchConflict={key:string;owner:string;path:string[];before:unknown;current:unknown;after:unknown};
export type BranchChoice='main'|'branch';
export type BranchChoices=Readonly<Record<string,BranchChoice>>;
export type BranchDelta=BranchConflict&{disabled:boolean;status:'ready'|'conflict'|'applied'|'skipped'|'disabled';reason?:string};
const patchKey=(owner:string,path:readonly string[])=>JSON.stringify([owner,...path]);
const prefix=(a:readonly string[],b:readonly string[])=>a.length<=b.length&&a.every((v,i)=>v===b[i]);
// A structural edit spanning a selected descendant stays atomic.
const inside=(boundary:BranchBoundary[]|undefined,owner:string,path:readonly string[])=>!boundary?.length||boundary.some(b=>b.owner===owner&&(prefix(b.path,path)||prefix(path,b.path)));
export type BranchWrite={owner:string;adapter:BranchAdapter;before:unknown;after:unknown};
type State=Map<string,unknown>;
type Storage=Pick<globalThis.Storage,'getItem'|'setItem'>&Partial<Pick<globalThis.Storage,'removeItem'>>;
const SLOT='omnium.state-branches.1';
const clone=<T>(value:T):T=>structuredClone(value);
// Opt in only for owners whose adapter never mutates its input.
export const branchValue=(adapter:BranchAdapter,value:unknown)=>adapter.immutable?value:clone(value);
const safePath=(path:unknown):path is string[]=>Array.isArray(path)&&path.every(k=>typeof k==='string'&&k!=='__proto__'&&k!=='constructor'&&k!=='prototype');

/** Main is canonical throughout; only owners with active overrides have a projected value. */
export function createStateBranches(host:{switchScope:(id:string|null)=>void;removeScope?:(id:string)=>void;merge:(writes:BranchWrite[])=>void;beforeSwitch?:()=>void}){
 const adapters=new Map<string,BranchAdapter>(),listeners=new Set<()=>void>(),library=new Map<string,Branch>();
 const main:State=new Map(),projected:State=new Map();
 let active:string|null=null,transitioning=false,nextId=1;
 let storage:Storage|undefined,timer:ReturnType<typeof setTimeout>|undefined,message='';
 const dirtyBranches=new Set<string>(),deletedBranches=new Set<string>();let indexDirty=false;
 const branchSlot=(id:string)=>SLOT+'.'+id;
 const belongs=(branch:Branch,owner:string,path:readonly string[])=>inside(branch.boundary,owner,path)||!!branch.changes.find(c=>c.owner===owner)?.patches.some(p=>prefix(p.path,path));
 const notify=()=>{for(const listener of listeners)listener();};
 const visible=(owner:string)=>projected.has(owner)?projected.get(owner):main.get(owner);
 function touch(id:string){dirtyBranches.add(id);}
 /** Use committed owner deltas directly. No discovery pass over unrelated state. */
 function capture(owner:string,edits:StatePatch[],current:unknown){
  if(transitioning)return;
  const adapter=adapters.get(owner);if(!adapter)return;
  if(!active){main.set(owner,current);return;}
  if(!edits.length)return;
  const branch=library.get(active)!,previous=visible(owner),original=main.get(owner);
  const local:StatePatch[]=[],shared:StatePatch[]=[];
  for(const p of edits)(belongs(branch,owner,p.path)?local:shared).push(p);
  let mainNext=original;
  if(shared.length){
   // Without an override, the owner already holds the validated Main value.
   if(!projected.has(owner)&&!local.length)mainNext=current;
   else{
    for(const p of shared)mainNext=put(mainNext,p.path,p.after);
    try{adapter.validate(branchValue(adapter,mainNext));}
    catch(error){
     transitioning=true;try{adapter.write(branchValue(adapter,previous));}finally{transitioning=false;}
     throw Error('This edit crosses the branch boundary and cannot be applied independently: '+(error instanceof Error?error.message:String(error)));
    }
   }
  }
  if(local.length){
   const old=branch.changes.find(c=>c.owner===owner);
   // Copy only the edited owner's patch list. Inherited immutable patches are shared.
   let patches=[...(old?.patches??[])];
   for(const edit of local){
    const ancestor=patches.find(p=>prefix(p.path,edit.path));
    if(ancestor){
     const tail=edit.path.slice(ancestor.path.length);
     const after=clone(tail.length?atPath(current,ancestor.path):edit.after);
     patches=patches.filter(p=>p!==ancestor);
     if(!sameValue(atPath(mainNext,ancestor.path),after))patches.push({...ancestor,after,disabled:undefined});
    }else{
     const descendants=patches.filter(p=>prefix(edit.path,p.path));
     let before=edit.before;
     for(const p of descendants)before=put(before,p.path.slice(edit.path.length),p.before);
     patches=patches.filter(p=>!descendants.includes(p));
     if(!sameValue(atPath(mainNext,edit.path),edit.after))patches.push({path:edit.path,before:clone(before),after:clone(edit.after)});
    }
   }
   branch.changes=branch.changes.filter(c=>c.owner!==owner);
   if(patches.length)branch.changes.push({owner,patches});
   touch(branch.id);
  }
  if(shared.length){main.set(owner,mainNext);adapter.saveMain?.(mainNext);}
  if(branch.changes.some(c=>c.owner===owner))projected.set(owner,current);
  else projected.delete(owner);
  if(local.length)schedule();
 }
 function record(owner:string,patches:StatePatch[],after?:unknown){
  if(transitioning)return;
  const adapter=adapters.get(owner);
  if(!adapter){if(owner==='world.camera')changed('world.camera.state');return;}
  const current=after===undefined?adapter.read():after;
  if(!active){main.set(owner,current);return;}
  const previous=visible(owner);
  if(owner==='workspace'){
   patches=patches.filter(p=>p.path[0]!=='session');
   const before=atPath(previous,['version']),after=atPath(current,['version']);
   if(!sameValue(before,after))patches=[...patches,{path:['version'],before,after}];
  }
  const compatible=main.has(owner)&&patches.every(p=>hasPatchParent(previous,p.path)&&sameValue(atPath(previous,p.path),p.before)&&sameValue(atPath(current,p.path),p.after));
  // Known owners with distinct history projections notify the branch engine
  // with their native committed snapshot. Reconcile only that owner if needed.
  if(compatible)capture(owner,patches,current);
  else capture(owner,diff(previous,current),current);
 }
 /** Explicit notification for existing non-undoable edits, never a global scan. */
 function changed(owner:string){
  if(transitioning)return;
  const adapter=adapters.get(owner);if(!adapter)return;
  const current=adapter.read();
  if(!active){main.set(owner,current);return;}
  capture(owner,diff(visible(owner),current),current);
 }
 function persist(){
  if(!storage)return !message;
  try{
   for(const id of dirtyBranches){const branch=library.get(id);if(branch)storage.setItem(branchSlot(id),JSON.stringify(branch));}
   if(indexDirty)storage.setItem(SLOT,JSON.stringify({version:2,nextId,ids:[...library.keys()]}));
   for(const id of deletedBranches)storage.removeItem?.(branchSlot(id));
   dirtyBranches.clear();deletedBranches.clear();indexDirty=false;message='';return true;
  }catch{message='Branch storage is full or unavailable. Changes remain in this tab.';return false;}
 }
 function flush(){
  if(timer!==undefined){clearTimeout(timer);timer=undefined;}
  const saved=persist();notify();return saved;
 }
 function schedule(){
  if(timer!==undefined)clearTimeout(timer);
  timer=setTimeout(()=>{timer=undefined;flush();},700);
 }
 function plan(base:State,branch:Branch,choices:BranchChoices={},preview=false){
  const values:State=new Map(),conflicts:BranchConflict[]=[],deltas:BranchDelta[]=[];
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
    adapter.validate(branchValue(adapter,next));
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
 function writesTo(values:State,restoreProjected=false):BranchWrite[]{
  const writes:BranchWrite[]=[];
  const owners=restoreProjected?new Set([...projected.keys(),...values.keys()]):values.keys();
  for(const owner of owners){
   const adapter=adapters.get(owner);if(!adapter)continue;const before=visible(owner),after=values.has(owner)?values.get(owner):main.get(owner);
   if(!sameValue(before,after))writes.push({owner,adapter,before,after});
  }
  return writes;
 }
 function project(id:string|null,values:State,changeScope:boolean){
  const previous=active,writes=writesTo(values,true),applied:BranchWrite[]=[];
  transitioning=true;active=id;
  try{
   for(const w of writes){applied.push(w);w.adapter.write(branchValue(w.adapter,w.after));}
   if(changeScope)host.switchScope(id);
   projected.clear();for(const [owner,value]of values)if(!sameValue(value,main.get(owner)))projected.set(owner,value);
  }catch(error){
   active=previous;
   for(const w of applied.reverse())try{w.adapter.write(branchValue(w.adapter,w.before));}catch{/* Preserve the original failure. */}
   throw error;
  }finally{transitioning=false;}
 }
 function switchTo(id:string|null){
  if(id===active)return;
  if(id!==null&&!library.has(id))throw Error('Saved branch not found.');
  host.beforeSwitch?.();
  const target=id===null?undefined:library.get(id)!;
  project(id,target?plan(main,target,{},true).values:new Map(),true);
  flush();
 }
 function getBranch(id:string){const branch=library.get(id);if(!branch)throw Error('Saved branch not found.');return branch;}
 function editDeltas(id:string,keys:readonly string[],operation:'enable'|'disable'|'remove'|'extract',name?:string){
  host.beforeSwitch?.();const branch=getBranch(id),selected=new Set(keys),previous=branch.changes;
  let extracted:Branch|undefined;
  if(operation==='extract'){
   const changes=branch.changes.map(c=>({owner:c.owner,patches:c.patches.filter(p=>selected.has(patchKey(c.owner,p.path)))})).filter(c=>c.patches.length);
   if(!changes.length)return;
   const newId='b'+nextId++;extracted={id:newId,name:name?.trim()||'Branch '+newId.slice(1),changes,boundary:branch.boundary};library.set(newId,extracted);
  }
  try{
   branch.changes=branch.changes.map(change=>({...change,patches:operation==='remove'||operation==='extract'?change.patches.filter(p=>!selected.has(patchKey(change.owner,p.path))):change.patches.map(p=>selected.has(patchKey(change.owner,p.path))?{...p,disabled:operation==='disable'?true:undefined}:p)})).filter(c=>c.patches.length);
   if(active===id)project(id,plan(main,branch,{},true).values,false);
  }catch(error){branch.changes=previous;if(extracted)library.delete(extracted.id);throw error;}
  touch(id);if(extracted){touch(extracted.id);indexDirty=true;}flush();return extracted?.id;
 }
 return {
  get active(){return active;},get transitioning(){return transitioning;},get message(){return message;},
  get list(){return [...library.values()].map(({id,name,changes,boundary})=>({id,name,boundary:boundary?clone(boundary):undefined,count:changes.reduce((n,c)=>n+c.patches.length,0)}));},
  get boundary(){const b=active?library.get(active)?.boundary:undefined;return b?clone(b):undefined;},
  // The legacy pose history is a projection of the complete camera owner.
  isShared(owner:string,path:readonly string[]){
   const b=active?library.get(active)?.boundary:undefined;
   if(!b?.length)return false;
   if(owner==='world.camera')return !b.some(x=>x.owner==='world.camera.state');
   return !belongs(library.get(active!)!,owner,path);
  },
  scopeOwners(){return [...adapters.keys()];},
  scopeChildren(owner:string,path:string[]){
   if(owner==='world.camera.state')return [];
   const value=atPath(adapters.get(owner)?.read(),path);
   return value&&typeof value==='object'&&!Array.isArray(value)?Object.keys(value).filter(key=>safePath([key])):[];
  },
  record,
  subscribe(listener:()=>void){listeners.add(listener);return()=>listeners.delete(listener);},
  register(owner:string,adapter:BranchAdapter){
   adapters.set(owner,adapter);
   main.set(owner,adapter.read());projected.delete(owner);
   return()=>{if(adapters.get(owner)===adapter){adapters.delete(owner);main.delete(owner);projected.delete(owner);}};

  },
  attachStorage(value:Storage){
   if(active)throw Error('Return to Main before loading saved branches.');
   storage=value;
   try{
    const raw=storage.getItem(SLOT);if(raw===null)return;
    const parsed=JSON.parse(raw);
    if(![1,2].includes(parsed?.version)||!Number.isSafeInteger(parsed.nextId)||parsed.nextId<1)throw Error('Invalid branch library.');
    const records=parsed.version===1?parsed.branches:Array.isArray(parsed.ids)&&parsed.ids.every((id:unknown)=>typeof id==='string'&&/^b[1-9][0-9]*$/.test(id))?parsed.ids.map((id:string)=>{const branch=JSON.parse(storage!.getItem(branchSlot(id))??'null');if(branch?.id!==id)throw Error('Missing saved branch.');return branch;}):undefined;
    if(!Array.isArray(records))throw Error('Invalid branch library.');
    const restored=new Map<string,Branch>();
    for(const branch of records){
     if(!branch||typeof branch.id!=='string'||!/^b[1-9][0-9]*$/.test(branch.id)||restored.has(branch.id)||typeof branch.name!=='string'||!branch.name.trim()||!Array.isArray(branch.changes))throw Error('Invalid saved branch.');
     if(branch.boundary!==undefined&&(!Array.isArray(branch.boundary)||branch.boundary.some((b:any)=>!b||typeof b.owner!=='string'||!safePath(b.path))))throw Error('Invalid branch boundary.');
     const owners=new Set<string>();
     for(const change of branch.changes){
      if(!change||typeof change.owner!=='string'||owners.has(change.owner)||!Array.isArray(change.patches)||change.patches.some((p:any)=>!p||!safePath(p.path)))throw Error('Invalid branch delta.');
      owners.add(change.owner);
     }
     restored.set(branch.id,branch);
    }
    library.clear();for(const [id,b]of restored)library.set(id,b);
    nextId=Math.max(parsed.nextId,...[...restored.keys()].map(id=>Number(id.slice(1))+1));
    if(parsed.version===1){for(const id of restored.keys())touch(id);indexDirty=true;}
    message='';notify();
   }catch{message='Saved branch library could not be read. It has not been overwritten.';storage=undefined;notify();}
  },
  changed,flush,
  create(name?:string,boundary?:BranchBoundary[]){
   host.beforeSwitch?.();const id='b'+nextId++,label=name?.trim()||'Branch '+id.slice(1);
   const parent=active?library.get(active):undefined;
   const scope=boundary===undefined?parent?.boundary:boundary.length?boundary:undefined;
   if(scope?.some(b=>!adapters.has(b.owner)||!safePath(b.path)))throw Error('Invalid branch boundary.');
   const changes=parent?(scope===parent.boundary||!scope?parent.changes:parent.changes.map(c=>({...c,patches:c.patches.filter(p=>inside(scope,c.owner,p.path))})).filter(c=>c.patches.length)):[];
   const branch:Branch={id,name:label,changes,boundary:scope?clone(scope):undefined};
   library.set(id,branch);touch(id);indexDirty=true;
   try{switchTo(id);}catch(error){library.delete(id);dirtyBranches.delete(id);throw error;}
   return id;
  },
  switchTo,
  rename(id:string,name:string){const b=library.get(id);if(!b)throw Error('Saved branch not found.');if(!name.trim())return;b.name=name.trim();touch(id);flush();},
  remove(id:string){if(active===id)switchTo(null);library.delete(id);dirtyBranches.delete(id);deletedBranches.add(id);indexDirty=true;host.removeScope?.(id);flush();},
  inspect(id:string=active??''){
   return plan(main,getBranch(id),{},true).deltas;
  },
  editDeltas,
  conflicts(id:string=active??''){
   return plan(main,getBranch(id),{},true).conflicts;
  },
  merge(id:string=active??'',choices:BranchChoices={}){
   host.beforeSwitch?.();const b=getBranch(id),base=main;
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
