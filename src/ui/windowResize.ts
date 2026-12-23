/** Corner resize uses one pickup rectangle. Opposite edges remain fixed even at size limits. */
type Rect=Pick<DOMRect,'left'|'top'|'width'|'height'>;
type Corner='nw'|'ne'|'sw'|'se';
type Limits={minWidth:number;maxWidth:number;minHeight:number;maxHeight:number};
export function resizeCorner(box:Rect,x:number,y:number,hit=20):Corner|undefined{
 const left=x-box.left,top=y-box.top,right=box.width-left,bottom=box.height-top;
 if(Math.min(left,top,right,bottom)<0)return;
 const horizontal=Math.min(left,right)<=hit?(left<=right?'w':'e'):undefined;
 const vertical=Math.min(top,bottom)<=hit?(top<=bottom?'n':'s'):undefined;
 return horizontal&&vertical?`${vertical}${horizontal}` as Corner:undefined;
}
export function resizeFromCorner(box:Rect,corner:Corner,dx:number,dy:number,limits:Limits):Rect{
 const west=corner.endsWith('w'),north=corner.startsWith('n');
 const width=Math.max(limits.minWidth,Math.min(limits.maxWidth,box.width+(west?-dx:dx)));
 const height=Math.max(limits.minHeight,Math.min(limits.maxHeight,box.height+(north?-dy:dy)));
 return {left:west?box.left+box.width-width:box.left,top:north?box.top+box.height-height:box.top,width,height};
}
export function windowResize(root:HTMLElement,record:(before:string)=>void){
 const controller=new AbortController(),signal=controller.signal;
 const handles:HTMLElement[]=[];
 // The frame owns corner hits; scrolling belongs to its inner content.
 root.setAttribute('data-window-resize','');
 for(const side of ['left','right'] as const){
  const handle=document.createElement('div');
  handle.setAttribute('aria-hidden','true');
  handle.style.cssText=`position:absolute;bottom:0;${side}:0;width:20px;height:20px;z-index:10;touch-action:none;cursor:${side==='left'?'nesw':'nwse'}-resize;`;
  root.append(handle);handles.push(handle);
 }
 let active:{pointer:number;corner:Corner;before:string;box:Rect;x:number;y:number;limits:Limits;released:boolean;pressedAt:number}|undefined;
 const cursor=(corner?:Corner)=>{
  const value=corner?(corner==='nw'||corner==='se'?'nwse':'nesw'):null;
  if(root.getAttribute('data-spatial-resize-cursor')===value)return;
  if(value)root.setAttribute('data-spatial-resize-cursor',value);
  else root.removeAttribute('data-spatial-resize-cursor');
 };
 const hit=(event:PointerEvent)=>{
  // Real controls keep their clicks even if the title or contents meet a corner.
  if(event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role=button],[role=combobox]'))return;
  return resizeCorner(root.getBoundingClientRect(),event.clientX,event.clientY);
 };
 const size=(value:string,fallback:number)=>/^\d+(?:\.\d+)?px$/.test(value)?parseFloat(value):fallback;
 root.addEventListener('pointerdown',event=>{
  if(active||event.button!==0)return;
  const corner=hit(event);if(!corner)return;
  const box=root.getBoundingClientRect(),style=getComputedStyle(root);
  active={released:false,pressedAt:performance.now(),pointer:event.pointerId,corner,before:root.style.cssText,box,x:event.clientX,y:event.clientY,limits:{
   minWidth:size(style.minWidth,1),minHeight:size(style.minHeight,1),
   maxWidth:size(style.maxWidth,innerWidth-16),maxHeight:size(style.maxHeight,innerHeight-16)
  }};
  event.preventDefault();event.stopImmediatePropagation();
  cursor(corner);
 },{capture:true,signal});
 root.addEventListener('pointermove',event=>{if(!active)cursor(event.buttons?undefined:hit(event));},{capture:true,signal});
 window.addEventListener('pointermove',event=>{
  if(!active)return;
  if(!root.isConnected){finish(true);return;}
  const point={x:event.clientX,y:event.clientY};
  const next=resizeFromCorner(active.box,active.corner,point.x-active.x,point.y-active.y,active.limits);
  event.preventDefault();event.stopImmediatePropagation();
  Object.assign(root.style,{left:`${next.left}px`,top:`${next.top}px`,right:'auto',width:`${next.width}px`,height:`${next.height}px`});
 },{capture:true,signal});
 function finish(cancel:boolean){
  if(!active)return;
  const before=active.before;active=undefined;cursor();
  if(cancel)root.style.cssText=before;
  else if(root.isConnected&&root.style.cssText!==before)record(before);
 }
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 window.addEventListener('pointerup',event=>{if(active&&event.button===0){consume(event);if(performance.now()-active.pressedAt>=200)finish(false);else active.released=true;}},{capture:true,signal});
 window.addEventListener('pointerdown',event=>{if(active&&active.released&&event.button===0){consume(event);finish(false);}},{capture:true,signal});
 window.addEventListener('keydown',event=>{if(active&&(event.code==='CapsLock'||event.key==='CapsLock')){finish(true);return;}if(active&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}},{capture:true,signal});
 window.addEventListener('pointercancel',()=>finish(true),{capture:true,signal});
 window.addEventListener('blur',()=>finish(true),{signal});
 root.addEventListener('pointerleave',()=>{if(!active)cursor();},{signal});
 return()=>{finish(true);controller.abort();cursor();root.removeAttribute('data-window-resize');for(const handle of handles)handle.remove();};
}
