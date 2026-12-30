import {universalHistory} from '../core/universalHistory.ts';
import type {ActionHistory} from '../composer/runtime/ui/actionHistory.ts';
import {sameValue} from '../core/equality.ts';
export const VIEW_CLOSE='omnium:window-close',VIEW_GEOMETRY='omnium:window-geometry',VIEW_ROUTE='omnium:window-route';
export type ViewSpec={kind:string;dismissOnOutside?:boolean;args?:unknown;point?:{x:number;y:number};selection?:unknown[];query?:string;instance?:number};
export type ViewState={menu:ViewSpec|null;windows:Record<string,ViewSpec>};
type Handle={root:HTMLElement;close:()=>unknown;ready?:Promise<void>};
/** Pure view descriptors; disposed views are reconstructed by registered factories. */
export function createViewHistory(history:ActionHistory,schedule:(fn:()=>void)=>void=fn=>requestAnimationFrame(fn)){
 let state:ViewState={menu:null,windows:{}},poses:Record<string,string>={},sequence=0,depth=0,writing=false,applying=false;
 let renderMenu:(spec:ViewSpec|null)=>void=()=>{};
 const factories=new Map<string,(spec:ViewSpec)=>void>(),pending=new Map<string,ViewSpec>(),initializing=new Set<number>();
 const live=new Map<string,{spec:ViewSpec;handle:Handle;stop:()=>void}>();let queued=false;
 const record=(before:ViewState,group?:string)=>history.record('ui.views',before,state,['ui'],['omnium'],group);
 const change=(next:ViewState,group?:string)=>{const before=state;state=next;if(!writing)record(before,group);};
 const pose=(slot:{spec:ViewSpec;handle:Handle},recorded=false)=>{const key=slot.spec.instance!,value=slot.handle.root.style.cssText;if(poses[key]===value)return;poses={...poses,[key]:value};if(!recorded&&!writing)history.branches.changed('ui.geometry');};
 function closeSlot(key:string){const slot=live.get(key);if(!slot)return;if(!writing)pose(slot);slot.handle.close();if(slot.handle.root.isConnected)throw Error('The window is busy and could not close.');slot.stop();live.delete(key);initializing.delete(slot.spec.instance!);}
 function apply(){
  queued=false;writing=true;applying=true;
  try{
   renderMenu(state.menu);
   for(const [key,slot]of [...live])if(!sameValue(state.windows[key],slot.spec))closeSlot(key);
   for(const [key,spec]of Object.entries(state.windows))if(!live.has(key)&&!pending.has(key)){
    const factory=factories.get(spec.kind);if(factory){pending.set(key,spec);factory(spec);}
   }
  }catch(error){history.message=String(error);}finally{writing=false;applying=false;}
 }
 const requestApply=()=>{if(!queued){queued=true;queueMicrotask(apply);}};
 history.register('ui.views',{read:()=>state,validate:(next:ViewState)=>{if(!next||typeof next!=='object'||!next.windows||typeof next.windows!=='object'||Array.isArray(next.windows))throw Error('Invalid view state.');for(const spec of [...Object.values(next.windows),...(next.menu?[next.menu]:[])])if(!spec||typeof spec.kind!=='string'||!Number.isSafeInteger(spec.instance)||spec.instance!<1)throw Error('Invalid view identity.');},write:(next:ViewState)=>{
  const before=state;state=next;sequence=Math.max(sequence,...Object.values(next.windows).map(spec=>spec.instance??0),next.menu?.instance??0);writing=true;
  try{for(const [key,slot]of [...live])if(!sameValue(state.windows[key],slot.spec))closeSlot(key);}
  catch(error){state=before;requestApply();throw error;}
  finally{writing=false;}
  for(const key of pending.keys())if(!sameValue(pending.get(key),state.windows[key]))pending.delete(key);
  requestApply();
 }});
 history.register('ui.geometry',{read:()=>poses,validate:(next:Record<string,string>)=>{if(!next||typeof next!=='object'||Array.isArray(next)||Object.values(next).some(v=>typeof v!=='string'))throw Error('Invalid window geometry.');},write:(next:Record<string,string>)=>{poses=next;for(const slot of live.values()){const css=poses[slot.spec.instance!];if(css!==undefined)slot.handle.root.style.cssText=css;}}});
 const api={
  snapshot(){for(const slot of live.values())pose(slot);return structuredClone({state,poses});},
  restore(snapshot:{state:ViewState;poses:Record<string,string>}){
   writing=true;try{for(const key of [...live.keys()])closeSlot(key);}finally{writing=false;}
   pending.clear();initializing.clear();state=structuredClone(snapshot.state);poses={...snapshot.poses};history.branches.changed('ui.views');history.branches.changed('ui.geometry');
   sequence=Math.max(sequence,...Object.values(state.windows).map(spec=>spec.instance??0),state.menu?.instance??0);requestApply();
  },
  defineWindow<Args extends unknown[]>(kind:string,create:(...args:Args)=>Handle){
   const construct=(spec:ViewSpec,restore?:ViewSpec)=>{const handle=create(...spec.args as Args);api.adopt(kind,spec,handle,restore);};
   factories.set(kind,spec=>construct(spec,spec));
   return(...args:Args)=>api.perform(()=>{closeSlot(kind);construct(api.reserve({kind,args}));});
  },
  wants(spec:ViewSpec){return Object.values(state.windows).some(wanted=>wanted.instance===spec.instance);},
  failed(spec:ViewSpec|undefined,error:unknown){if(spec)for(const [key,wanted]of pending)if(wanted.instance===spec.instance)pending.delete(key);history.message=String(error);},
  reserve(spec:ViewSpec){return {...spec,instance:++sequence};},
  get state(){return state;},get restoring(){return writing||pending.size>0||initializing.size>0;},get performing(){return depth>0;},get rendering(){return applying;},
  menuRenderer(render:(spec:ViewSpec|null)=>void){renderMenu=render;},factory(kind:string,create:(spec:ViewSpec)=>void){factories.set(kind,create);},
  perform(action:()=>void,actionId?:string){history.transaction(()=>{depth++;try{action();}finally{depth--;}},actionId);},
  menu(spec:ViewSpec){change({...state,menu:{...spec,instance:++sequence}});applying=true;try{renderMenu(state.menu);}finally{applying=false;}},
  query(value:string){if(state.menu&&(state.menu.query??'')!==value)change({...state,menu:{...state.menu,query:value}},`view-query:${state.menu.instance}`);},
  hideMenu(outside=false){if(outside&&state.menu?.dismissOnOutside===false)return;if(state.menu!==null)change({...state,menu:null});renderMenu(null);},
  // Multiple views of one kind have distinct identities, including during replay.
  // Retain the old singleton key when available for older saved sessions.
  adoptInstance(requested:ViewSpec,handle:Handle,restore?:ViewSpec){
   const spec=restore??api.reserve(requested);
   const key=restore?Object.keys(state.windows).find(key=>state.windows[key].instance===spec.instance):state.windows[spec.kind]?`${spec.kind}:${spec.instance}`:spec.kind;
   if(key===undefined){handle.close();return;}
   api.adopt(key,spec,handle,restore);
  },
  adopt(key:string,requested:ViewSpec,handle:Handle,restore?:ViewSpec,initial=false){
   const wanted=state.windows[key];
   if(restore&&(!wanted||wanted.instance!==restore.instance)){handle.close();return;}
   const spec=restore?wanted:{...requested,instance:requested.instance??++sequence};pending.delete(key);
   live.get(key)?.stop();handle.root.dataset.historyWindow=key;
   if(restore){handle.root.dataset.historyPlacement='restore';const css=poses[spec.instance!];if(css!==undefined)handle.root.style.cssText=css;}
   const closed=()=>{const slot=live.get(key);if(slot?.handle!==handle||writing)return;pose(slot);slot.stop();live.delete(key);initializing.delete(spec.instance!);const windows={...state.windows};delete windows[key];change({...state,windows});};
   const moved=()=>{const before=poses;pose({spec,handle},true);history.record('ui.geometry',before,poses,['ui'],['omnium',key]);};
   const routed=(event:Event)=>{const slot=live.get(key);if(!slot||writing)return;slot.spec={...slot.spec,args:(event as CustomEvent).detail};change({...state,windows:{...state.windows,[key]:slot.spec}});};
   handle.root.addEventListener(VIEW_CLOSE,closed);handle.root.addEventListener(VIEW_GEOMETRY,moved);handle.root.addEventListener(VIEW_ROUTE,routed);
   live.set(key,{spec,handle,stop:()=>{handle.root.removeEventListener(VIEW_CLOSE,closed);handle.root.removeEventListener(VIEW_GEOMETRY,moved);handle.root.removeEventListener(VIEW_ROUTE,routed);}});
   initializing.add(spec.instance!);
   if(!restore){const next={menu:initial?state.menu:null,windows:{...state.windows,[key]:spec}};if(initial){state=next;history.branches.changed('ui.views');}else change(next);if(!initial)renderMenu(null);}
   const placed=()=>schedule(()=>{initializing.delete(spec.instance!);if(live.get(key)?.handle!==handle)return;if(poses[spec.instance!]===undefined)pose({spec,handle});else if(restore)handle.root.style.cssText=poses[spec.instance!];
    const active=new Set([...live.values()].map(slot=>String(slot.spec.instance)));const keys=Object.keys(poses).filter(id=>!active.has(id));if(keys.length>256){const next={...poses};for(const id of keys.slice(0,keys.length-256))delete next[id];poses=next;history.branches.changed('ui.geometry');}
   });
   if(handle.ready)void handle.ready.then(placed);else placed();
  },
 };return api;
}
export const viewHistory=createViewHistory(universalHistory);
