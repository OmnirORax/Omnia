import {viewHistory} from '../../ui/viewHistory.ts';
import {universalHistory} from '../../core/universalHistory.ts';
import {createTransientStore} from './ui/transientStore.ts';
import {emptyUILayout,validateUILayout,type UILayout} from './ui/layout.ts';
import {normalizeController,type Controller} from './appearance/model.ts';
import type {HistoryCategory} from './ui/actionHistory.ts';

export const nativeLayout=createTransientStore(emptyUILayout());
export const nativeAppearance=createTransientStore<Controller|undefined>(undefined);
const snapshot=()=>({layout:nativeLayout.getSnapshot(),controller:nativeAppearance.getCommittedSnapshot()});
type Interface=ReturnType<typeof snapshot>;
// V1 records the complete interface at its state owner, rather than inspecting
// which particular widget happened to call an update function.
universalHistory.register('interface',{read:snapshot,branch:{
 read:snapshot,
 validate:value=>{
  validateUILayout(value.layout);
  const c=value?.controller;if(c===undefined)return;
  if(!c||c.version!==1||!c.values||!c.locks||!c.disconnected||!c.refined||!c.instances||!Array.isArray(c.sets)||!c.sets.some((set:any)=>set.id===c.activeSet))throw Error('Invalid interface appearance.');
  const normalized=normalizeController(c,(_key,v)=>typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)?v:undefined);
  if(Object.keys(c.values).length!==Object.keys(normalized.values).length||Object.entries(c.values).some(([id,values])=>!values||Object.keys(values).length!==Object.keys(normalized.values[id]??{}).length))throw Error('Invalid interface appearance values.');
 },
 write:(value:Interface)=>{nativeLayout.set(validateUILayout(value.layout));nativeAppearance.set(value.controller);},
},comparison:{read:nativeAppearance.getCommittedSnapshot,show:nativeAppearance.setPreview,clear:nativeAppearance.clearPreview},write:(state:Interface)=>{
 const layout=validateUILayout(state.layout);nativeLayout.set(layout);nativeAppearance.set(state.controller);
}});
function commit(change:(before:Interface)=>Interface){
 const before=snapshot(),after=change(before);if(before.layout===after.layout&&before.controller===after.controller)return;
 nativeLayout.set(after.layout);nativeAppearance.set(after.controller);
 const categories:HistoryCategory[]=[],contexts=new Set(['omnium',universalHistory.activeContext,...universalHistory.contextPath]);
 if(before.layout!==after.layout){categories.push('ui');for(const id of new Set([...Object.keys(before.layout.windows),...Object.keys(after.layout.windows)]))if(before.layout.windows[id]!==after.layout.windows[id])contexts.add(`window:${id}`);}
 if(before.controller!==after.controller)categories.push('appearance');
 const event=typeof window==='undefined'?undefined:window.event,active=typeof document==='undefined'?undefined:document.activeElement;
 const group=event?.type==='input'?`field:${active?.getAttribute('aria-label')??''}`:event?`event:${event.type}:${event.timeStamp}`:undefined;
 if(!viewHistory.restoring||event)universalHistory.record('interface',before,after,categories,[...contexts],group,after);
 else universalHistory.branches.changed('interface');
}
export function updateNativeLayout(change:(layout:UILayout)=>UILayout){commit(before=>({...before,layout:change(before.layout)}));}
const appearanceEdits=new Set<(before:Controller|undefined,after:Controller)=>void>();
export function onNativeAppearanceEdit(listener:(before:Controller|undefined,after:Controller)=>void){
 appearanceEdits.add(listener);return ()=>appearanceEdits.delete(listener);
}
export function updateNativeAppearance(controller:Controller){
 const before=nativeAppearance.getCommittedSnapshot();
 if(before===controller)return;
 universalHistory.transaction(()=>{
  commit(state=>({...state,controller}));
  for(const listener of appearanceEdits)listener(before,controller);
 });
}
