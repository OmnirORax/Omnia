import {windowViewport} from './windowViewport.ts';
import {createRelativePointer} from './relativePointer.ts';
/** Shared floating-surface pickup: click to move, click to place. */
export function windowDrag(root:HTMLElement,heading:HTMLElement,record?:(before:string)=>void,options?:{translateScale:()=>number}){
 heading.style.cursor='move';heading.style.touchAction='none';
 let active:{before:string;box:DOMRect;start:{x:number;y:number};initial:number[];scale:number;released:boolean}|undefined;
 const relative=createRelativePointer(()=>finish(true));
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 function finish(cancel:boolean){
  const current=active;if(!current)return;active=undefined;relative.stop();
  if(cancel)root.style.cssText=current.before;
  else if(root.isConnected&&root.style.cssText!==current.before)record?.(current.before);
 }
 heading.onpointerdown=event=>{
  if(active||event.button!==0||event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role="button"]')&&!(options&&event.target===heading))return;
  const start={x:event.clientX,y:event.clientY};
  active={before:root.style.cssText,box:root.getBoundingClientRect(),start,initial:(root.style.translate||'0 0').split(' ').map(Number.parseFloat),scale:options?.translateScale()??1,released:false};
  event.preventDefault();if(options)event.stopPropagation();
  relative.start(heading,start,{requireLock:true});
 };
 const unobserve=relative.observeMove(event=>{
  if(!active||!relative.locked)return;
  if(!root.isConnected){finish(true);return;}
  const {box,start,initial,scale}=active,point=relative.sample(event),v=windowViewport();
  const x=Math.max(v.left,Math.min(v.left+v.width-40,box.left+point.x-start.x)),y=Math.max(v.top,Math.min(v.top+v.height-30,box.top+point.y-start.y));
  consume(event);
  if(options)root.style.translate=`${(initial[0]||0)+(x-box.left)/scale}px ${(initial[1]||0)+(y-box.top)/scale}px`;
  else{root.style.left=`${x}px`;root.style.top=`${y}px`;root.style.right='auto';}
 });
 const up=(event:PointerEvent)=>{if(active&&event.button===0){active.released=true;consume(event);}};
 const down=(event:PointerEvent)=>{if(active?.released&&event.button===0){consume(event);finish(false);}};
 const key=(event:KeyboardEvent)=>{if(active&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}};
 const cancel=()=>finish(true);
 window.addEventListener('pointerup',up,true);window.addEventListener('pointerdown',down,true);
 window.addEventListener('keydown',key,true);window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
 return()=>{finish(true);unobserve();heading.onpointerdown=null;window.removeEventListener('pointerup',up,true);window.removeEventListener('pointerdown',down,true);window.removeEventListener('keydown',key,true);window.removeEventListener('pointercancel',cancel,true);window.removeEventListener('blur',cancel);};
}
