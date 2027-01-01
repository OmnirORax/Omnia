import {universalHistory} from '../core/universalHistory.ts';
import {activateSpatialValueDrag} from './spatialValueDrag.ts';
import {windowViewport} from './windowViewport.ts';
type Partner={root:HTMLElement;box:Pick<DOMRect,'left'|'top'|'width'|'height'>;before:string;record:(before:string)=>void};
const unavailable=({root}:Partner)=>!root.isConnected||root.hidden;
const pickups=new WeakMap<HTMLElement,(event:PointerEvent,partners:Partner[])=>void>();
export const windowPickup=(root:HTMLElement)=>pickups.get(root);

function place(root:HTMLElement,x:number,y:number){
 root.style.left=`${x}px`;root.style.top=`${y}px`;root.style.right='auto';
}

/** Shared floating-surface pickup: click to move, click to place. */
export function windowDrag(root:HTMLElement,heading:HTMLElement,record?:(before:string)=>void,options?:{translateScale:()=>number}){
 heading.style.cursor='move';heading.style.touchAction='none';
 type Active={pulses?:Animation[];partners?:Partner[];before:string;box:DOMRect;start:{x:number;y:number};initial:number[];scale:number;released:boolean;pressedAt:number;x:number;y:number;axis:'x'|'y';adjusting:boolean;releaseSlider?:()=>void};
 let active:Active|undefined;
 const cursorState=()=>globalThis.document?.documentElement;
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 function finish(cancel:boolean){
  const current=active;if(!current)return;active=undefined;cursorState()?.removeAttribute('data-window-repositioning');current.releaseSlider?.();heading.style.cursor='move';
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
 function limits(axis:'x'|'y',current=active){
  const v=windowViewport(),min=axis==='x'?v.left:v.top;
  if(current?.partners){
   // Intersect all windows' allowed translations in the primary's coordinates.
   const horizontal=axis==='x',origin=horizontal?'left':'top',size=horizontal?'width':'height';
   const reach=horizontal?40:30;
   let low=min,extent=current.adjusting?current.box[size]:reach;
   for(const {box} of current.partners){
    const offset=box[origin]-current.box[origin];
    low=Math.max(low,min-offset);
    extent=Math.max(extent,offset+(current.adjusting?box[size]:reach));
   }
   return {min:low,max:Math.max(low,min+v[size]-extent)};
  }
  return {min,max:Math.max(min,min+(axis==='x'?v.width-(current?.adjusting?current.box.width:40):v.height-(current?.adjusting?current.box.height:30)))};
 }
 function position(current:Active,x:number,y:number){
  const horizontal=limits('x'),vertical=limits('y');
  current.x=Math.max(horizontal.min,Math.min(horizontal.max,x));
  current.y=Math.max(vertical.min,Math.min(vertical.max,y));
  if(options)root.style.translate=`${(current.initial[0]||0)+(current.x-current.box.left)/current.scale}px ${(current.initial[1]||0)+(current.y-current.box.top)/current.scale}px`;
  else{
   place(root,current.x,current.y);
   if(current.partners)for(const peer of current.partners)place(peer.root,peer.box.left+(current.x-current.box.left),peer.box.top+(current.y-current.box.top));
  }
 }
 function begin(event:PointerEvent,partners?:Partner[]){
  if(active||event.button!==0||!partners&&event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role="button"]')&&!(options&&event.target===heading))return;
  const start={x:event.clientX,y:event.clientY};
  const box=root.getBoundingClientRect();
  const current:Active={partners,before:root.style.cssText,box,start,initial:(root.style.translate||'0 0').split(' ').map(Number.parseFloat),scale:options?.translateScale()??1,released:false,pressedAt:performance.now(),x:box.left,y:box.top,axis:'x',adjusting:false};active=current;
  // Scaled dial handles retain their existing placement while their own numeric
  // editor owns input; ordinary floating windows lend their position axes.
  if(!options){
   // Animate the rendered surface without changing the saved geometry or paint settings.
   if(typeof root.animate==='function'&&!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
    const surfaces=[root,...(partners??[]).map(peer=>peer.root)];
    current.pulses=surfaces.map(surface=>surface.animate(
     [{filter:'brightness(1)'},{filter:'brightness(1.25)'}],
     {duration:600,direction:'alternate',iterations:Infinity,easing:'ease-in-out',composite:'add'}
    ));
   }
   heading.style.cursor='inherit';
   const read=()=>({value:current[current.axis],...limits(current.axis)});
   const write=(value:number)=>{if(active!==current||!Number.isFinite(value))return;current.adjusting=true;position(current,current.axis==='x'?value:current.x,current.axis==='y'?value:current.y);};
   const accept=(text:string)=>{const value=Number(text);if(!text.trim()||!Number.isFinite(value))return false;write(value);return true;};
   current.releaseSlider=activateSpatialValueDrag({
    root,get adjusting(){return current.adjusting;},
    beginAdjustment:()=>{if(!current.adjusting){current.adjusting=true;position(current,current.x,current.y);}},
    selectAxis:axis=>{const changed=current.axis!==axis;current.axis=axis;return changed;},
    finish,
    adapter:{buttonStep:true,read,bounds:()=>limits(current.axis),actual:()=>current[current.axis],
     input:write,subdivide:value=>{write(value);return true;},
     increment:delta=>{write(current[current.axis]+delta);return read();},
     scale:factor=>{write(current[current.axis]*factor);return read();},
     text:{input:text=>{accept(text);},accept},
     commit:()=>{},cancel:()=>{}}
   });
  }
  cursorState()?.setAttribute('data-window-repositioning','');
  event.preventDefault();if(options)event.stopPropagation();
 }
 heading.onpointerdown=event=>begin(event);
 if(!options)pickups.set(root,begin);
 const move=(event:PointerEvent)=>{
  if(!active)return;
  if(root.isConnected===false||active.partners?.some(unavailable)){finish(true);return;}
  if(active.adjusting)return;
  const {box,start}=active;
  consume(event);position(active,box.left+event.clientX-start.x,box.top+event.clientY-start.y);
 };
 const up=(event:PointerEvent)=>{if(active&&!active.adjusting&&event.button===0){consume(event);if(performance.now()-active.pressedAt>=200)finish(false);else active.released=true;}};
 const down=(event:PointerEvent)=>{if(active?.released&&!active.adjusting&&event.button===0){consume(event);finish(false);}};
 const key=(event:KeyboardEvent)=>{if(active&&(event.code==='CapsLock'||event.key==='CapsLock')){finish(true);return;}if(active&&!active.adjusting&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}};
 const leave=(event:PointerEvent)=>{if(active?.released&&event.relatedTarget===null)finish(false);};
 const cancel=()=>finish(true);
 window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointerdown',down,true);
 window.addEventListener('pointerout',leave,true);window.addEventListener('keydown',key,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
 return()=>{pickups.delete(root);finish(true);window.removeEventListener('pointermove',move,true);heading.onpointerdown=null;window.removeEventListener('pointerup',up,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerout',leave,true);window.removeEventListener('keydown',key,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
