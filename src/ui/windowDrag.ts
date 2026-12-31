import {activateSpatialValueDrag} from './spatialValueDrag.ts';
import {windowViewport} from './windowViewport.ts';
/** Shared floating-surface pickup: click to move, click to place. */
export function windowDrag(root:HTMLElement,heading:HTMLElement,record?:(before:string)=>void,options?:{translateScale:()=>number}){
 heading.style.cursor='move';heading.style.touchAction='none';
 type Active={before:string;box:DOMRect;start:{x:number;y:number};initial:number[];scale:number;released:boolean;pressedAt:number;x:number;y:number;axis:'x'|'y';adjusting:boolean;releaseSlider?:()=>void};
 let active:Active|undefined;
 const cursorState=()=>globalThis.document?.documentElement;
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 // One DOM placement per frame. Keep the latest pointer coordinates available
 // synchronously to the position editor and flush before recording history.
 let frame:number|undefined;
 function stopFrame(){
  if(frame!==undefined){window.cancelAnimationFrame(frame);frame=undefined;}
 }
 function finish(cancel:boolean){
  if(frame!==undefined&&active&&!cancel&&root.isConnected)paint(active);
  stopFrame();
  const current=active;if(!current)return;active=undefined;cursorState()?.removeAttribute('data-window-repositioning');current.releaseSlider?.();heading.style.cursor='move';
  if(cancel)root.style.cssText=current.before;
  else if(root.isConnected&&root.style.cssText!==current.before)record?.(current.before);
 }
 function limits(axis:'x'|'y',current=active,v=windowViewport()){
  const min=axis==='x'?v.left:v.top;
  return {min,max:Math.max(min,min+(axis==='x'?v.width-(current?.adjusting?current.box.width:40):v.height-(current?.adjusting?current.box.height:30)))};
 }
 function position(current:Active,x:number,y:number,queue=false){
  const view=windowViewport(),horizontal=limits('x',current,view),vertical=limits('y',current,view);
  current.x=Math.max(horizontal.min,Math.min(horizontal.max,x));
  current.y=Math.max(vertical.min,Math.min(vertical.max,y));
  if(queue&&window.requestAnimationFrame){
   frame??=window.requestAnimationFrame(()=>{
    frame=undefined;
    if(active!==current)return;
    if(!root.isConnected){finish(true);return;}
    paint(current);
   });
  }else{stopFrame();paint(current);}
 }
 function paint(current:Active){
  if(options)root.style.translate=`${(current.initial[0]||0)+(current.x-current.box.left)/current.scale}px ${(current.initial[1]||0)+(current.y-current.box.top)/current.scale}px`;
  else{root.style.left=`${current.x}px`;root.style.top=`${current.y}px`;if(root.style.right!=='auto')root.style.right='auto';}
 }
 heading.onpointerdown=event=>{
  if(active||event.button!==0||event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role="button"]')&&!(options&&event.target===heading))return;
  const start={x:event.clientX,y:event.clientY};
  const box=root.getBoundingClientRect();
  const current:Active={before:root.style.cssText,box,start,initial:(root.style.translate||'0 0').split(' ').map(Number.parseFloat),scale:options?.translateScale()??1,released:false,pressedAt:performance.now(),x:box.left,y:box.top,axis:'x',adjusting:false};active=current;
  // Scaled dial handles retain their existing placement while their own numeric
  // editor owns input; ordinary floating windows lend their position axes.
  if(!options){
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
  
 };
 const move=(event:PointerEvent)=>{
  if(!active)return;
  if(root.isConnected===false){finish(true);return;}
  if(active.adjusting)return;
  const {box,start}=active;
  consume(event);position(active,box.left+event.clientX-start.x,box.top+event.clientY-start.y,!options);
 };
 const up=(event:PointerEvent)=>{if(active&&!active.adjusting&&event.button===0){consume(event);if(performance.now()-active.pressedAt>=200)finish(false);else active.released=true;}};
 const down=(event:PointerEvent)=>{if(active?.released&&!active.adjusting&&event.button===0){consume(event);finish(false);}};
 const key=(event:KeyboardEvent)=>{if(active&&(event.code==='CapsLock'||event.key==='CapsLock')){finish(true);return;}if(active&&!active.adjusting&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}};
 const leave=(event:PointerEvent)=>{if(active?.released&&event.relatedTarget===null)finish(false);};
 const cancel=()=>finish(true);
 window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointerdown',down,true);
 window.addEventListener('pointerout',leave,true);window.addEventListener('keydown',key,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
 return()=>{finish(true);window.removeEventListener('pointermove',move,true);heading.onpointerdown=null;window.removeEventListener('pointerup',up,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerout',leave,true);window.removeEventListener('keydown',key,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
