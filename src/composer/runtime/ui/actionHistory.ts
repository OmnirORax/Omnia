import { sameValue } from "../valueEquality.ts";
import { createTransientStore } from "./transientStore.ts";
import {createStateComparison,type ComparisonAdapter,type StateComparison} from "./stateComparison.ts";
import {diff,atPath,put,composePatches,type StatePatch as Patch} from "./statePatches.ts";
import {createStateBranches,branchValue,type BranchAdapter,type StateBranches} from "./stateBranches.ts";

export type HistoryMode = "recent" | "context" | "selective";
export type HistoryCategory = "omnium" | "ui" | "appearance" | "settings" | "camera";
export type HistoryOptions = { mode: HistoryMode; categories: HistoryCategory[]; steps: number; limit: number; minimum: number };
type Adapter = { read: () => unknown; write: (value: any) => void; comparison?:ComparisonAdapter; branch?:BranchAdapter|false; validate?:(value:any)=>void; saveMain?:(value:any)=>void; matches?:(path:readonly string[],actual:unknown,expected:unknown)=>boolean };
type Entry = { id: number; owner: string; categories: HistoryCategory[]; contexts: string[]; patches: Patch[]; undone: boolean; group?: string; at: number; changes?:Entry[]; actionId?:string; undoRank?:number };
const equal = (a: unknown, b: unknown) => sameValue(a, b);
export type ActionHistory = {
  getSnapshot: () => number; subscribe: (listener: () => void, filter?: (owners: readonly string[]|undefined)=>boolean) => () => void; set: (value: number) => void;
  activeContext: string; contextPath: string[]; options: HistoryOptions; message: string;
  register: (owner: string, adapter: Adapter) => () => void;
  suspendTravel: () => () => void;
  readonly grouping: boolean;
  toggleGrouping: () => boolean;
  readonly currentActionId:string|undefined;
  readonly comparison:StateComparison;
  readonly branches:StateBranches;
  transaction: (action:()=>void,actionId?:string) => void;
  configure: (patch: Partial<HistoryOptions>) => void;
  record: (owner: string, before: unknown, after: unknown, categories: HistoryCategory[], contexts: string[], group?: string,branchAfter?:unknown) => void;
  rebase: (owner:string,path:readonly string[],transform:(value:unknown)=>unknown,before:unknown,after:unknown,branchAfter:unknown) => void;
  discard: (matches: (owner: string, patch: Patch) => boolean) => void;
  candidates: (direction: "undo" | "redo", options?: HistoryOptions) => Entry[];
  travel: (direction: "undo" | "redo", options?: HistoryOptions) => number;
};
export function createActionHistory(initial?: Partial<HistoryOptions>): ActionHistory {
  const store = createTransientStore(0), adapters = new Map<string, Adapter>(),comparison=createStateComparison();
  let entries: Entry[] = [], redoOrder: number[] = [], sequence = 0, replaying = false, transactionDepth=0;
  let actionId:string|undefined,undoRank=0;
  const travelSuspensions=new Set<symbol>();
  let batch:{entry?:Entry}|undefined;
  let scope:string|null=null;
  const scopes=new Map<string|null,{entries:Entry[];redoOrder:number[]}>();
  const branches=createStateBranches({
    beforeSwitch:()=>{comparison.clear();flushPending();finishBatch();},
    switchScope(id){
      if(scope===id)return;
      flushPending();finishBatch();scopes.set(scope,{entries,redoOrder});
      const next=scopes.get(id);entries=next?.entries??[];redoOrder=next?.redoOrder??[];scope=id;
      api.message='';store.set(store.getSnapshot()+1);
    },
    removeScope(id){scopes.delete(id);},
    merge(writes){
      const prepared=writes.map(w=>({...w,historyAdapter:adapters.get(w.owner)!,historyBefore:adapters.get(w.owner)!.read()}));
      const applied:typeof prepared=[];
      api.transaction(()=>{
        try{for(const w of prepared){applied.push(w);w.adapter.write(branchValue(w.adapter,w.after));}}
        catch(error){for(const w of applied.reverse())try{w.adapter.write(branchValue(w.adapter,w.before));}catch{/* Preserve original failure. */}throw error;}
        for(const w of prepared)api.record(w.owner,w.historyBefore,w.historyAdapter.read(),['omnium','appearance','settings'],api.contextPath,undefined,w.adapter.read());
      });
    }
  });
  const eventId=()=>typeof window!=='undefined'&&window.event?`${window.event.type}:${window.event.timeStamp}`:undefined;
  let pending:Entry[]=[];
  let publishedOwners:readonly string[]|undefined;
  const api: ActionHistory = {
    ...store,comparison,branches,
    subscribe(listener,filter){return store.subscribe(filter?()=>{if(filter(publishedOwners))listener();}:listener);},
    activeContext: "omnium", contextPath: ["omnium"],
    options: { mode: "recent", categories: ["ui"], steps: 1, limit: 10, minimum: 1 } as HistoryOptions,
    message: "",
    register(owner: string, adapter: Adapter) { const stop=comparison.register(owner,adapter.comparison),stopBranch=adapter.branch===false?()=>{}:branches.register(owner,adapter.branch??{read:adapter.read,write:adapter.write,validate:adapter.validate??(()=>{}),saveMain:adapter.saveMain});adapters.set(owner, adapter); return () => { if (adapters.get(owner) === adapter){adapters.delete(owner);stop();stopBranch();} }; },
    suspendTravel(){const token=Symbol('history-travel-suspension');travelSuspensions.add(token);let released=false;return ()=>{if(released)return;released=true;travelSuspensions.delete(token);};},
    configure(patch: Partial<HistoryOptions>) {
      const next = { ...api.options, ...patch };
      next.limit = Math.max(1, Math.min(10, Math.floor(Number(next.limit) || 1)));
      next.minimum = Math.max(1, Math.min(next.limit, Math.floor(Number(next.minimum) || 1)));
      next.steps = Math.max(next.minimum, Math.min(next.limit, Math.floor(Number(next.steps) || 1)));
      api.options = next; store.set(store.getSnapshot() + 1);
    },
    get grouping(){return batch!==undefined;},
    toggleGrouping(){
      flushPending();
      if(batch)finishBatch();
      else{batch={};store.set(store.getSnapshot()+1);}
      return api.grouping;
    },
    get currentActionId(){return actionId??eventId();},
    transaction(action,id){
      const previousId=actionId;if(!transactionDepth)actionId=id??eventId();transactionDepth++;
      try{action();}finally{
        transactionDepth--;
        if(!transactionDepth)flushPending();actionId=previousId;
      }
    },
    record(owner: string, before: unknown, after: unknown, categories: HistoryCategory[], contexts: string[], group?: string,branchAfter?:unknown) {
      if (replaying||branches.transitioning) return;
      const patches = diff(before, after);
      if(patches.length||branchAfter!==undefined||owner==='world.camera')branches.record(owner,patches,branchAfter??(adapters.get(owner)?.branch===undefined?after:undefined));
      if(!patches.length)return;
      if(transactionDepth){
        const previous=pending.find(entry=>entry.owner===owner);
        if(previous){previous.patches=composePatches(previous.patches,patches);previous.categories=[...new Set([...previous.categories,...categories])];previous.contexts=[...new Set([...previous.contexts,...contexts])];pending=pending.filter(entry=>entry.patches.length);}
        else pending.push({id:++sequence,owner,categories,contexts,patches,undone:false,group,at:Date.now()});
        return;
      }
      route({id:++sequence,owner,categories,contexts,patches,undone:false,group,at:Date.now(),actionId:api.currentActionId});
    },
    rebase(owner,path,transform,before,after,branchAfter){
      flushPending();
      const prefix=(a:readonly string[],b:readonly string[])=>a.length<=b.length&&a.every((key,i)=>key===b[i]);
      const seen=new Set<Entry>();
      const visit=(entry:Entry)=>{if(seen.has(entry))return;seen.add(entry);for(const change of entry.changes??[entry]){if(change.owner!==owner)continue;change.patches=change.patches.map(p=>{
        if(prefix(p.path,path)){const tail=path.slice(p.path.length);const apply=(v:unknown)=>tail.length?(v===undefined?v:put(v,tail,transform(atPath(v,tail)))):transform(v);return {...p,before:apply(p.before),after:apply(p.after)};}
        if(prefix(path,p.path)){const tail=p.path.slice(path.length);return {...p,before:atPath(transform(put(before,tail,p.before)),tail),after:atPath(transform(put(before,tail,p.after)),tail)};}
        return p;
      }).filter(p=>!equal(p.before,p.after));}};
      entries.forEach(visit);for(const value of scopes.values())value.entries.forEach(visit);if(batch?.entry)visit(batch.entry);
      branches.record(owner,[{path:[...path],before,after}],branchAfter);store.set(store.getSnapshot()+1);
    },
    discard(matches){
      flushPending();
      // An expired resource invalidates its whole action, including coupled owners.
      const keep=(entry:Entry)=>!(entry.changes??[entry]).some(change=>change.patches.some(p=>matches(change.owner,p)));
      const retained=(list:Entry[],redo:number[])=>{const next=list.filter(keep),ids=new Set(next.map(e=>e.id));return {entries:next,redoOrder:redo.filter(id=>ids.has(id))};};
      if(batch?.entry&&!keep(batch.entry))batch.entry=undefined;
      ({entries,redoOrder}=retained(entries,redoOrder));
      for(const [id,value] of scopes)scopes.set(id,retained(value.entries,value.redoOrder));
      store.set(store.getSnapshot()+1);
    },
    candidates(direction: "undo" | "redo", options = api.options) {
      if(batch)return [];
      const shared=scope!==null&&branches.boundary?scopes.get(null):undefined;
      const visible=shared?[...entries,...shared.entries.filter(entry=>(entry.changes??[entry]).every(c=>c.patches.every(p=>branches.isShared(c.owner,p.path))))]:entries;
      const ordered=direction==='undo'?[...visible].sort((a,b)=>b.at-a.at||b.id-a.id):shared?visible.filter(e=>e.undone).sort((a,b)=>(b.undoRank??0)-(a.undoRank??0)):redoOrder.map(id=>entries.find(entry=>entry.id===id)!).filter(Boolean);
      return ordered.filter(entry => entry.undone === (direction === "redo") && (options.mode === "recent" || options.mode === "context" && entry.contexts.includes(api.activeContext) || options.mode === "selective" && entry.categories.some(category => options.categories.includes(category))));
    },
    travel(direction: "undo" | "redo", options = api.options) {
      let count = 0; api.message = "";
      if(travelSuspensions.size){api.message='Undo and redo are paused while a document response is streaming.';return 0;}
      flushPending();
      if(batch){api.message='Resume undo recording to undo or redo edits.';return 0;}
      const steps = Math.max(options.minimum ?? 1, Math.min(10, options.limit, options.steps));
      for (const entry of api.candidates(direction, options).slice(0, steps)) {
        const changes=entry.changes??[entry],ordered=direction==='undo'?[...changes].reverse():changes;
        const expected=direction==='undo'?'after':'before',replacement=direction==='undo'?'before':'after';
        const prepared:{owner:string;adapter:Adapter;before:unknown;after:unknown;patches:Patch[]}[]=[];
        let blocked=false;
        for(const change of ordered){const adapter=adapters.get(change.owner);if(!adapter){api.message='This action owner is unavailable.';blocked=true;break;}
          let value=adapter.read();const before=value;
          if(change.patches.some(patch=>!(adapter.matches?.(patch.path,atPath(value,patch.path),patch[expected])??equal(atPath(value,patch.path),patch[expected])))){api.message=`A later edit overlaps this action (${change.owner}). Undo the newer overlapping action first.`;blocked=true;break;}
          for(const patch of change.patches)value=put(value,patch.path,patch[replacement]);prepared.push({owner:change.owner,adapter,before,after:value,patches:change.patches.map(p=>({path:p.path,before:p[expected],after:p[replacement]}))});
        }
        if(blocked)break;
        replaying=true;let written=0;
        try{for(const change of prepared){change.adapter.write(change.after);written++;}for(const change of prepared)branches.record(change.owner,change.patches);}
        catch{for(const change of prepared.slice(0,written).reverse())try{change.adapter.write(change.before);}catch{/* Retain the failure message. */}api.message='This action could not be restored safely; history was left unchanged.';blocked=true;}
        finally{replaying=false;}
        if(blocked)break;
        entry.undone = direction === "undo";
        if(entry.undone)entry.undoRank=++undoRank;
        if(entries.includes(entry)){redoOrder=redoOrder.filter(id=>id!==entry.id);if(entry.undone)redoOrder.unshift(entry.id);}
        else{const shared=scopes.get(null);if(shared){shared.redoOrder=shared.redoOrder.filter(id=>id!==entry.id);if(entry.undone)shared.redoOrder.unshift(entry.id);}}
        count++;
      }
      store.set(store.getSnapshot() + 1); return count;
    },
  };
  function mergeEntry(previous:Entry,next:Entry){
    const changes=previous.changes??[{...previous,changes:undefined}];
    for(const incoming of next.changes??[next]){
      const prior=changes.find(change=>change.owner===incoming.owner);
      if(prior){prior.patches=composePatches(prior.patches,incoming.patches);prior.categories=[...new Set([...prior.categories,...incoming.categories])];prior.contexts=[...new Set([...prior.contexts,...incoming.contexts])];
      }else changes.push(incoming);
    }
    const retained=changes.filter(change=>change.patches.length);
    if(retained.length===1){const id=previous.id,actionId=previous.actionId;Object.assign(previous,retained[0],{id,actionId,changes:undefined});}
    else{previous.owner='@transaction';previous.patches=[];previous.changes=retained;previous.categories=[...new Set(retained.flatMap(c=>c.categories))];previous.contexts=[...new Set(retained.flatMap(c=>c.contexts))];}
    previous.at=Date.now();
  }
  function append(entry:Entry,coalesce:boolean){
    entries=entries.filter(e=>!e.undone);redoOrder=[];
    const previous=entries.at(-1),id=entry.actionId;
    if(coalesce&&id&&previous?.actionId===id)mergeEntry(previous,entry);
    else if(coalesce&&entry.group&&!entry.changes&&!previous?.changes&&previous?.group===entry.group&&previous.owner===entry.owner&&entry.at-previous.at<700){
      mergeEntry(previous,entry);previous.actionId=id;
    }else entries.push(entry);
    entries=entries.filter(e=>e.changes?.length||e.patches.length).slice(-100);
  }
  function finishBatch(){
    if(!batch)return;
    const entry=batch.entry;
    batch=undefined;
    if(entry&&(entry.changes?.length||entry.patches.length)){
      route({...entry,actionId:undefined,group:undefined},false);
    }else store.set(store.getSnapshot()+1);
  }
  function route(entry:Entry,coalesce=true){
    if(batch){
      if(batch.entry)mergeEntry(batch.entry,entry);
      else batch.entry={...entry};
      publish(entry);
      return;
    }
    if(scope===null||!branches.boundary)append(entry,coalesce);
    else{
      const changes=entry.changes??[entry],local:Entry[]=[],shared:Entry[]=[];
      for(const change of changes){
        const outside=change.patches.filter(p=>branches.isShared(change.owner,p.path));
        const inside=change.patches.filter(p=>!branches.isShared(change.owner,p.path));
        if(outside.length)shared.push({...change,patches:outside,changes:undefined});
        if(inside.length)local.push({...change,patches:inside,changes:undefined});
      }
      const pack=(group:Entry[]):Entry=>group.length===1?{...group[0],id:++sequence,actionId:entry.actionId,group:coalesce?group[0].group:undefined,at:entry.at}:{...entry,id:++sequence,owner:'@transaction',patches:[],changes:group,categories:[...new Set(group.flatMap(c=>c.categories))],contexts:[...new Set(group.flatMap(c=>c.contexts))]};
      if(shared.length){
        const branchEntries=entries,branchRedo=redoOrder,main=scopes.get(null);
        entries=main?.entries??[];redoOrder=main?.redoOrder??[];
        try{append(pack(shared),coalesce);scopes.set(null,{entries,redoOrder});}finally{entries=branchEntries;redoOrder=branchRedo;}
      }
      if(local.length)append(pack(local),coalesce);
    }
    publish(entry);
  }
  function publish(entry:Entry){
    api.message='';const previousOwners=publishedOwners;publishedOwners=(entry.changes??[entry]).map(change=>change.owner);
    try{store.set(store.getSnapshot()+1);}finally{publishedOwners=previousOwners;}
  }
  function flushPending(){
    if(!pending.length)return;
    const changes=pending;pending=[];
    const id=api.currentActionId;
    if(changes.length===1)route({...changes[0],actionId:id});
    else route({id:++sequence,owner:'@transaction',patches:[],changes,categories:[...new Set(changes.flatMap(c=>c.categories))],contexts:[...new Set(changes.flatMap(c=>c.contexts))],undone:false,at:Date.now(),actionId:id});
  }
  if (initial) api.configure({
    ...(initial.mode && ["recent", "context", "selective"].includes(initial.mode) ? { mode: initial.mode } : {}),
    ...(Array.isArray(initial.categories) ? { categories: initial.categories.filter(id => ["omnium", "ui", "appearance", "settings", "camera"].includes(id)) } : {}),
    steps: initial.steps ?? 1, limit: initial.limit ?? 10, minimum: initial.minimum ?? 1,
  });
  return api;
}

