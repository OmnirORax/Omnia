import {windowViewport} from './windowViewport.ts';
/** Shared floating-surface pickup: click to move, click to place. */
export function windowDrag(root:HTMLElement,heading:HTMLElement,record?:(before:string)=>void,options?:{translateScale:()=>number}){
 heading.style.cursor='move';heading.style.touchAction='none';
 let active:{before:string;box:DOMRect;start:{x:number;y:number};initial:number[];scale:number;released:boolean;pressedAt:number}|undefined;
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 function finish(cancel:boolean){
  const current=active;if(!current)return;active=undefined;
  if(cancel)root.style.cssText=current.before;
  else if(root.isConnected&&root.style.cssText!==current.before)record?.(current.before);
 }
 heading.onpointerdown=event=>{
  if(active||event.button!==0||event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role="button"]')&&!(options&&event.target===heading))return;
  const start={x:event.clientX,y:event.clientY};
  active={before:root.style.cssText,box:root.getBoundingClientRect(),start,initial:(root.style.translate||'0 0').split(' ').map(Number.parseFloat),scale:options?.translateScale()??1,released:false,pressedAt:performance.now()};
  event.preventDefault();if(options)event.stopPropagation();
  
 };
 const move=(event:PointerEvent)=>{
  if(!active)return;
  if(root.isConnected===false){finish(true);return;}
  const {box,start,initial,scale}=active,point={x:event.clientX,y:event.clientY},v=windowViewport();
  const x=Math.max(v.left,Math.min(v.left+v.width-40,box.left+point.x-start.x)),y=Math.max(v.top,Math.min(v.top+v.height-30,box.top+point.y-start.y));
  consume(event);
  if(options)root.style.translate=`${(initial[0]||0)+(x-box.left)/scale}px ${(initial[1]||0)+(y-box.top)/scale}px`;
  else{root.style.left=`${x}px`;root.style.top=`${y}px`;root.style.right='auto';}
 };
 const up=(event:PointerEvent)=>{if(active&&event.button===0){consume(event);if(performance.now()-active.pressedAt>=200)finish(false);else active.released=true;}};
 const down=(event:PointerEvent)=>{if(active?.released&&event.button===0){consume(event);finish(false);}};
 const key=(event:KeyboardEvent)=>{if(active&&(event.code==='CapsLock'||event.key==='CapsLock')){finish(true);return;}if(active&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}};
 const cancel=()=>finish(true);
 window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointerdown',down,true);
 window.addEventListener('keydown',key,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
 return()=>{finish(true);window.removeEventListener('pointermove',move,true);heading.onpointerdown=null;window.removeEventListener('pointerup',up,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
