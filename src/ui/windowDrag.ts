import {selectionLatch} from './selectionLatch.ts';
import {pulseWindow,type WindowPulse} from '../properties/windowPulse.ts';
import {universalHistory} from '../core/universalHistory.ts';
import {activateSpatialValueDrag,getWindowGesture,spatialAxisAdapter} from './spatialValueDrag.ts';
import {otherWindowBounds} from './windowExpansion.ts';
import {windowViewport,freeSpan,windowGeometryFrame} from './windowViewport.ts';
type Partner={root:HTMLElement;box:Pick<DOMRect,'left'|'top'|'width'|'height'>;before:string;record:(before:string)=>void};
const unavailable=({root}:Partner)=>!root.isConnected||root.hidden;
const pickups=new WeakMap<HTMLElement,(event:PointerEvent,partners:Partner[])=>void>();
export const windowPickup=(root:HTMLElement)=>pickups.get(root);

type Point={x:number;y:number};
type Selectable={heading:HTMLElement;record:(before:string)=>void;lift:(point:Point,partners:Partner[],slider:boolean)=>void};
const selectable=new WeakMap<HTMLElement,Selectable>();
let movingGroup:{members:Set<HTMLElement>;cancel:()=>void}|undefined;
let selection:{members:Set<HTMLElement>;cancel:()=>void}|undefined;

function windowAt(target:EventTarget|null){
 for(let node=target instanceof Element?target:null;node;node=node.parentElement){
  if(selectable.has(node as HTMLElement))return node as HTMLElement;
 }
}
function blank(target:Element,root:HTMLElement,heading:HTMLElement){
 const control=target.closest('button,input,select,textarea,a,label,summary,[role="button"],[role="combobox"],[role="slider"],[contenteditable],.cm-editor,[tabindex],canvas,svg');
 if(control&&control!==root&&root.contains(control))return false;
 return target===root||target===heading||target.classList.contains('panel-body')||
  !Array.from(target.childNodes).some(n=>n.nodeType===3&&n.textContent?.trim());
}
type ResizeSelection=(point:Point,members:Set<HTMLElement>)=>void;
export const windowSelectionActive=()=>!!(selection||movingGroup);
type SelectionPlan={cursor?:string;peers?:HTMLElement[];resize?:ResizeSelection};
export const selectionOperation=new WeakMap<HTMLElement,(event:PointerEvent,shift:boolean)=>SelectionPlan|undefined>();
export function clearWindowSelection(root:HTMLElement){
 if(!movingGroup?.members.has(root))return;
 window.removeEventListener('keydown',swapSelected,true);
 for(const member of movingGroup.members)member.removeAttribute('data-window-selected');
 movingGroup=undefined;
}
// Resolve once, before the sweep crosses other handles. Blank space has no operation.
function handlePlan(root:HTMLElement,heading:HTMLElement,event:PointerEvent,shift:boolean){
 const plan=selectionOperation.get(root)?.(event,shift);
 if(plan)return plan;
 const target=event.target;
 if(target instanceof Element&&heading instanceof Element&&heading.contains(target)&&!target.closest('button,input,select,textarea,a,[role=button],[contenteditable]'))return {};
}
export function selectHoveredWindow(root:HTMLElement,pointer:PointerEvent,key:KeyboardEvent){
 const item=selectable.get(root);
 if(!item||selection||getWindowGesture()||key.repeat||key.altKey||key.metaKey||key.defaultPrevented)return;
 const target=pointer.target;
 if(!(target instanceof Element)||windowAt(target)!==root)return;
 const plan=handlePlan(root,item.heading,pointer,key.shiftKey);
 if(!plan)return;
 key.preventDefault();key.stopImmediatePropagation();
 selectWindows(root,pointer,plan);
}
function swapSelected(event:KeyboardEvent){
 const group=selection??movingGroup;
 if(group?.members.size!==2||event.defaultPrevented||event.isComposing||event.altKey||event.metaKey||event.ctrlKey||event.shiftKey||event.key.toLowerCase()!=='s')return;
 event.preventDefault();event.stopImmediatePropagation();
 if(event.repeat)return;
 const [a,b]=group.members;
 // Roll back any uncommitted move or resize before exchanging positions.
 group.cancel();
 const first=selectable.get(a),second=selectable.get(b);
 if(!first||!second||!a.isConnected||!b.isConnected||a.hidden||b.hidden||!a.getClientRects().length||!b.getClientRects().length)return;
 const left=a.getBoundingClientRect(),right=b.getBoundingClientRect();
 if(left.left===right.left&&left.top===right.top)return;
 const beforeA=a.style.cssText,beforeB=b.style.cssText;
 universalHistory.transaction(()=>{
  place(a,right.left,right.top);
  place(b,left.left,left.top);
  first.record(beforeA);
  second.record(beforeB);
 });
}
function selectWindows(first:HTMLElement,event:PointerEvent,plan?:SelectionPlan){
 selectionLatch.use();
 const {peers,resize}=plan??{};
 const members=new Set<HTMLElement>();
 let point={x:event.clientX,y:event.clientY};
 function add(root?:HTMLElement){
  if(!root||members.has(root)||(resize&&!selectionOperation.has(root)))return;
  members.add(root);root.setAttribute('data-window-selected','');
 }
 function move(e:PointerEvent){
  point={x:e.clientX,y:e.clientY};
  add(windowAt(document.elementFromPoint(point.x,point.y)));
 }
 function stop(){
  selection=undefined;
  document.documentElement.removeAttribute('data-window-selecting');
  window.removeEventListener('pointermove',move,true);
  window.removeEventListener('keydown',key,true);
  window.removeEventListener('blur',cancel);
  window.removeEventListener('pointercancel',cancel,true);
 }
 function cancel(){
  window.removeEventListener('keydown',swapSelected,true);
  stop();
  for(const root of members)root.removeAttribute('data-window-selected');
 }
 function key(e:KeyboardEvent){
  if(e.key==='CapsLock'){cancel();return;}
  if(e.key!=='Escape'&&e.key!=='Control')return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.key==='Escape'){cancel();return;}
  if(e.repeat)return;
  selectionLatch.use();
  const partners:Partner[]=[];
  for(const root of members){
   const item=selectable.get(root);
   if(!item||!root.isConnected||root.hidden||!root.getClientRects().length){cancel();return;}
   if(!resize&&root!==first)partners.push({root,record:item.record,box:root.getBoundingClientRect(),before:root.style.cssText});
  }
  stop();
  if(resize)resize(point,members);
  else selectable.get(first)!.lift(point,partners,!!plan);
  movingGroup={members,cancel:()=>getWindowGesture()?.finish(true)};
 }
 selection={members,cancel};
 window.addEventListener('keydown',swapSelected,true);
 add(first);peers?.forEach(add);
 document.documentElement.setAttribute('data-window-selecting',plan?.cursor??'move');
 window.addEventListener('pointermove',move,true);
 window.addEventListener('keydown',key,true);
 window.addEventListener('blur',cancel);
 window.addEventListener('pointercancel',cancel,true);
}

let readPulse:()=>WindowPulse|undefined=()=>undefined;
export function bindWindowPulse(read:typeof readPulse){readPulse=read;}

function place(root:HTMLElement,x:number,y:number){
 const style=root.style,left=`${x}px`,top=`${y}px`;
 if(style.left!==left)style.left=left;
 if(style.top!==top)style.top=top;
 if(style.right!=='auto')style.right='auto';
}

/** Shared floating-surface pickup: click to move, click to place. */
export function windowDrag(root:HTMLElement,heading:HTMLElement,record?:(before:string)=>void,options?:{translateScale:()=>number}){
 heading.style.cursor='move';heading.style.touchAction='none';
 type Active={frame:ReturnType<typeof windowGeometryFrame>;neighbors?:ReturnType<typeof otherWindowBounds>;pulses?:Animation[];partners?:Partner[];before:string;box:DOMRect;start:{x:number;y:number};initial:number[];scale:number;released:boolean;pressedAt:number;x:number;y:number;axis:'x'|'y';adjusting:boolean;releaseSlider?:()=>void};
 let active:Active|undefined;
 const cursorState=()=>globalThis.document?.documentElement;
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 function finish(cancel:boolean){
  const current=active;if(!current)return;active=undefined;current.frame.finish(cancel);cursorState()?.removeAttribute('data-window-repositioning');current.releaseSlider?.();heading.style.cursor='move';
  clearWindowSelection(root);
  current.pulses?.forEach(pulse=>pulse.cancel());
  const peers=current.partners;
  if(peers){
   if(cancel||!root.isConnected||peers.some(unavailable)){
    root.style.cssText=current.before;
    for(const peer of peers)peer.root.style.cssText=peer.before;
   }else universalHistory.transaction(()=>{
    if(root.style.cssText!==current.before)record?.(current.before);
    for(const peer of peers)if(peer.root.style.cssText!==peer.before)peer.record(peer.before);
   });
   return;
  }
  if(cancel)root.style.cssText=current.before;
  else if(root.isConnected&&root.style.cssText!==current.before)record?.(current.before);
 }
 function limits(axis:'x'|'y',current:Active,slider=current.adjusting,view=windowViewport()){
  const horizontal=axis==='x';
  const origin=horizontal?'left':'top',size=horizontal?'width':'height';
  let min=view[origin],max=min+view[size];
  // Only the slider stops at obstacles. Snapshot siblings once, then use
  // the current perpendicular position when switching axes.
  const neighbors=slider?(current.neighbors??=otherWindowBounds(root,current.partners)):undefined;
  const include=(box:Partner['box'])=>{
   const offset=box[origin]-current.box[origin];
   if(neighbors){
    const live={width:box.width,height:box.height,left:current.x+(box.left-current.box.left),top:current.y+(box.top-current.box.top)};
    const {low,high}=freeSpan(live,view,neighbors,horizontal);
    min=Math.max(min,low-offset);
    max=Math.min(max,high-offset-box[size]);
   }else{
    min=Math.max(min,view[origin]-offset);
    max=Math.min(max,view[origin]+view[size]-offset-(horizontal?40:30));
   }
  };
  include(current.box);
  if(current.partners)for(const peer of current.partners)include(peer.box);
  return {min,max:Math.max(min,max)};
 }
 function position(current:Active,x:number,y:number){
  const view=windowViewport(),horizontal=limits('x',current,current.adjusting,view),vertical=limits('y',current,current.adjusting,view);
  current.x=Math.max(horizontal.min,Math.min(horizontal.max,x));
  current.y=Math.max(vertical.min,Math.min(vertical.max,y));
  current.frame.request();
 }
 function paint(current:Active){
  if(options)root.style.translate=`${(current.initial[0]||0)+(current.x-current.box.left)/current.scale}px ${(current.initial[1]||0)+(current.y-current.box.top)/current.scale}px`;
  else{
   place(root,current.x,current.y);
   if(current.partners)for(const peer of current.partners)place(peer.root,peer.box.left+(current.x-current.box.left),peer.box.top+(current.y-current.box.top));
  }
 }
 function begin(event:PointerEvent,partners?:Partner[]){
  if(active||event.button!==0||!partners&&event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role="button"]')&&!(options&&event.target===heading))return;
  event.preventDefault();if(options)event.stopPropagation();
  lift({x:event.clientX,y:event.clientY},partners,false,event.shiftKey);
 }
 function lift(start:Point,partners:Partner[]|undefined,released:boolean,activation:boolean|'selection'=false){
  const box=root.getBoundingClientRect();
  const current:Active={frame:windowGeometryFrame(()=>paint(current)),partners,before:root.style.cssText,box,start,initial:(root.style.translate||'0 0').split(' ').map(Number.parseFloat),scale:options?.translateScale()??1,released,pressedAt:performance.now(),x:box.left,y:box.top,axis:'x',adjusting:false};active=current;
  // Scaled dial handles retain their existing placement while their own numeric
  // editor owns input; ordinary floating windows lend their position axes.
  if(!options){
   // Animate the rendered surface without changing the saved geometry or paint settings.
   const pulse=readPulse();
   current.pulses=[root,...(partners??[]).map(peer=>peer.root)]
    .map(surface=>pulseWindow(surface,pulse)).filter((animation):animation is Animation=>!!animation);
   heading.style.cursor='inherit';
   const write=(value:number)=>{if(active!==current||!Number.isFinite(value))return;current.adjusting=true;position(current,current.axis==='x'?value:current.x,current.axis==='y'?value:current.y);};
   current.releaseSlider=activateSpatialValueDrag({
    root,get adjusting(){return current.adjusting;},
    beginAdjustment:()=>{current.adjusting=true;cursorState()?.removeAttribute('data-window-repositioning');},
    selectAxis:axis=>{const changed=current.axis!==axis;current.axis=axis;return changed;},
    finish,
    adapter:spatialAxisAdapter(()=>current[current.axis],()=>limits(current.axis,current,true),write)
   },activation);
  }
  if(!current.adjusting)cursorState()?.setAttribute('data-window-repositioning','');
 }
 heading.onpointerdown=event=>begin(event);
 if(!options){
  pickups.set(root,begin);
  selectable.set(root,{heading,record:record??(()=>{}),lift:(point,partners,slider)=>lift(point,partners,true,slider?'selection':false)});
 }
 const move=(event:PointerEvent)=>{
  if(!active)return;
  if(root.isConnected===false||active.partners?.some(unavailable)){finish(true);return;}
  if(active.adjusting)return;
  const {box,start}=active;
  consume(event);position(active,box.left+event.clientX-start.x,box.top+event.clientY-start.y);
 };
 const up=(event:PointerEvent)=>{if(active&&!active.released&&!active.adjusting&&event.button===0){consume(event);if(performance.now()-active.pressedAt>=200)finish(false);else active.released=true;}};
 const down=(event:PointerEvent)=>{
  if(event.button!==0)return;
  if(active?.released&&!active.adjusting){consume(event);finish(false);return;}
  if(selection){consume(event);return;}
  if(options||!event.ctrlKey||event.shiftKey||event.altKey||event.metaKey||active||getWindowGesture()||event.defaultPrevented)return;
  if(event.target instanceof Element&&windowAt(event.target)===root){
   const plan=handlePlan(root,heading,event,event.shiftKey);
   if(!plan&&!blank(event.target,root,heading))return;
   consume(event);selectWindows(root,event,plan);
  }
 };
 const key=(event:KeyboardEvent)=>{if(active&&(event.code==='CapsLock'||event.key==='CapsLock')){finish(true);return;}if(active&&!active.adjusting&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}};
 const leave=(event:PointerEvent)=>{if(active?.released&&event.relatedTarget===null)finish(false);};
 const cancel=()=>finish(true);
 window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointerdown',down,true);
 window.addEventListener('pointerout',leave,true);window.addEventListener('keydown',key,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
 return()=>{if(selection?.members.has(root))selection.cancel();if(movingGroup?.members.has(root))movingGroup.cancel();selectable.delete(root);pickups.delete(root);finish(true);window.removeEventListener('pointermove',move,true);heading.onpointerdown=null;window.removeEventListener('pointerup',up,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerout',leave,true);window.removeEventListener('keydown',key,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
