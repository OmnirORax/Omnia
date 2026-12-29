import {activateSpatialValueDrag} from './spatialValueDrag.ts';
import {windowViewport} from './windowViewport.ts';
type SnapRect={left:number;top:number;width:number;height:number};
/** Conventional edge snapping: top maximizes; sides split the workspace; corners quarter it. */
export function windowSnapBounds(view:SnapRect,box:SnapRect,threshold=16):SnapRect|undefined{
 const left=box.left<=view.left+threshold,right=box.left+box.width>=view.left+view.width-threshold;
 const top=box.top<=view.top+threshold,bottom=box.top+box.height>=view.top+view.height-threshold;
 if(top&&!left&&!right)return {...view};
 if((left||right)&&top|| (left||right)&&bottom){
  return {left:left?view.left:view.left+view.width/2,top:top?view.top:view.top+view.height/2,width:view.width/2,height:view.height/2};
 }
 if(left||right)return {left:left?view.left:view.left+view.width/2,top:view.top,width:view.width/2,height:view.height};
 return undefined;
}

/** Shared floating-surface pickup: click to move, click to place. */
export function windowDrag(root:HTMLElement,heading:HTMLElement,record?:(before:string)=>void,options?:{translateScale:()=>number}){
 heading.style.cursor='move';heading.style.touchAction='none';
 type Active={before:string;box:DOMRect;start:{x:number;y:number};initial:number[];scale:number;released:boolean;pressedAt:number;x:number;y:number;axis:'x'|'y';adjusting:boolean;releaseSlider?:()=>void};
 let active:Active|undefined;
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 function finish(cancel:boolean){
  const current=active;if(!current)return;active=undefined;current.releaseSlider?.();heading.style.cursor='move';
  if(cancel)root.style.cssText=current.before;
  else if(root.isConnected&&!options){
   const view=windowViewport(),rect=root.getBoundingClientRect(),snap=windowSnapBounds(view,{left:current.x,top:current.y,width:rect.width,height:rect.height});
   if(snap)Object.assign(root.style,{left:`${snap.left}px`,top:`${snap.top}px`,right:'auto',width:`${snap.width}px`,height:`${snap.height}px`,minWidth:'0px',minHeight:'0px'});
   if(root.style.cssText!==current.before)record?.(current.before);
  }else if(root.isConnected&&root.style.cssText!==current.before)record?.(current.before);
 }
 function limits(axis:'x'|'y',current=active){
  const v=windowViewport(),min=axis==='x'?v.left:v.top;
  return {min,max:Math.max(min,min+(axis==='x'?v.width-(current?.adjusting?current.box.width:40):v.height-(current?.adjusting?current.box.height:30)))};
 }
 function position(current:Active,x:number,y:number){
  const horizontal=limits('x'),vertical=limits('y');
  current.x=Math.max(horizontal.min,Math.min(horizontal.max,x));
  current.y=Math.max(vertical.min,Math.min(vertical.max,y));
  if(options)root.style.translate=`${(current.initial[0]||0)+(current.x-current.box.left)/current.scale}px ${(current.initial[1]||0)+(current.y-current.box.top)/current.scale}px`;
  else{root.style.left=`${current.x}px`;root.style.top=`${current.y}px`;root.style.right='auto';}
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
  event.preventDefault();if(options)event.stopPropagation();
  
 };
 const move=(event:PointerEvent)=>{
  if(!active)return;
  if(root.isConnected===false){finish(true);return;}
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
 return()=>{finish(true);window.removeEventListener('pointermove',move,true);heading.onpointerdown=null;window.removeEventListener('pointerup',up,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerout',leave,true);window.removeEventListener('keydown',key,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
