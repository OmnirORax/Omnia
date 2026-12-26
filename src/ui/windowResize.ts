/** Frame resize uses one pickup rectangle. Opposite edges remain fixed even at size limits. */
type Rect=Pick<DOMRect,'left'|'top'|'width'|'height'>;
type Corner='nw'|'ne'|'sw'|'se';
type ResizeDirection=Corner|'n'|'s'|'w'|'e';
type Limits={minWidth:number;maxWidth:number;minHeight:number;maxHeight:number};
export function resizeCorner(box:Rect,x:number,y:number,hit=20):Corner|undefined{
 const left=x-box.left,top=y-box.top,right=box.width-left,bottom=box.height-top;
 if(Math.min(left,top,right,bottom)<0)return;
 const horizontal=Math.min(left,right)<=hit?(left<=right?'w':'e'):undefined;
 const vertical=Math.min(top,bottom)<=hit?(top<=bottom?'n':'s'):undefined;
 return horizontal&&vertical?`${vertical}${horizontal}` as Corner:undefined;
}
export function resizeEdge(box:Rect,x:number,y:number,hit=5):ResizeDirection|undefined{
 const corner=resizeCorner(box,x,y);if(corner)return corner;
 const left=x-box.left,top=y-box.top,right=box.width-left,bottom=box.height-top;
 const nearest=Math.min(left,top,right,bottom);
 if(nearest<0||nearest>hit)return;
 return nearest===left?'w':nearest===right?'e':nearest===top?'n':'s';
}
export function resizeFromCorner(box:Rect,corner:ResizeDirection,dx:number,dy:number,limits:Limits):Rect{
 const west=corner.endsWith('w'),north=corner.startsWith('n');
 const width=corner.includes('w')||corner.includes('e')?Math.max(limits.minWidth,Math.min(limits.maxWidth,box.width+(west?-dx:dx))):box.width;
 const height=corner.includes('n')||corner.includes('s')?Math.max(limits.minHeight,Math.min(limits.maxHeight,box.height+(north?-dy:dy))):box.height;
 return {left:west?box.left+box.width-width:box.left,top:north?box.top+box.height-height:box.top,width,height};
}
export function windowResize(root:HTMLElement,record:(before:string)=>void){
 const controller=new AbortController(),signal=controller.signal;
 // Resize hits are viewport-relative to the frame, independent of scrolling.
 // No child handles or separate scroll container are needed.
 let active:{pointer:number;corner:ResizeDirection;before:string;box:Rect;x:number;y:number;limits:Limits;released:boolean;pressedAt:number}|undefined;
 const cursor=(corner?:ResizeDirection)=>{
  const value=corner?(corner==='n'||corner==='s'?'ns':corner==='w'||corner==='e'?'ew':corner==='nw'||corner==='se'?'nwse':'nesw'):null;
  if(root.getAttribute('data-spatial-resize-cursor')===value)return;
  if(value)root.setAttribute('data-spatial-resize-cursor',value);
  else root.removeAttribute('data-spatial-resize-cursor');
 };
 const hit=(event:PointerEvent)=>{
  const corner=resizeEdge(root.getBoundingClientRect(),event.clientX,event.clientY);
  if(!corner)return;
  // The lower frame corners retain their reserved resize area even over
  // scrolled content. Title-bar controls take precedence at upper corners.
  if((corner.length===1||corner.startsWith('n'))&&event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role=button],[role=combobox]'))return;
  return corner;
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
 window.addEventListener('pointerout',event=>{if(active?.released&&event.relatedTarget===null)finish(false);},{capture:true,signal});
 window.addEventListener('pointercancel',()=>finish(true),{capture:true,signal});
 window.addEventListener('blur',()=>finish(true),{signal});
 root.addEventListener('pointerleave',()=>{if(!active)cursor();},{signal});
 return()=>{finish(true);controller.abort();cursor();};
}
