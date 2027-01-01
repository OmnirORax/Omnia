import {windowPickup} from './windowDrag.ts';
import {universalHistory} from '../core/universalHistory.ts';
import {fitWindowToViewport,windowViewport} from './windowViewport.ts';

/** Frame resize uses one pickup rectangle for each participating window. */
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
export function resizeEdge(box:Rect,x:number,y:number,hit=9):ResizeDirection|undefined{
 const corner=resizeCorner(box,x,y);if(corner)return corner;
 const left=x-box.left,top=y-box.top,right=box.width-left,bottom=box.height-top;
 const nearest=Math.min(left,top,right,bottom);
 if(nearest<0||nearest>hit)return;
 return nearest===left?'w':nearest===right?'e':nearest===top?'n':'s';
}
export function resizeFromCorner(box:Rect,corner:ResizeDirection,dx:number,dy:number,limits:Limits,symmetric:boolean|{x:boolean;y:boolean}=false):Rect{
 const sx=typeof symmetric==='boolean'?symmetric:symmetric.x,sy=typeof symmetric==='boolean'?symmetric:symmetric.y;
 const west=corner.endsWith('w'),north=corner.startsWith('n');
 const width=corner.includes('w')||corner.includes('e')?Math.max(limits.minWidth,Math.min(limits.maxWidth,box.width+(west?-dx:dx)*(sx?2:1))):box.width;
 const height=corner.includes('n')||corner.includes('s')?Math.max(limits.minHeight,Math.min(limits.maxHeight,box.height+(north?-dy:dy)*(sy?2:1))):box.height;
 return {left:sx?box.left+(box.width-width)/2:west?box.left+box.width-width:box.left,top:sy?box.top+(box.height-height)/2:north?box.top+box.height-height:box.top,width,height};
}
const resizable = new Map<HTMLElement,(before:string)=>void>();
const opposite = {e:'w',w:'e',n:'s',s:'n'} as const;
function visibleContour(box:Rect,view:Rect):Rect{
 const left=Math.max(box.left,view.left),top=Math.max(box.top,view.top);
 return {left,top,width:Math.min(box.left+box.width,view.left+view.width)-left,height:Math.min(box.top+box.height,view.top+view.height)-top};
}
function pickup(root:HTMLElement,record:(before:string)=>void){
 const box:Rect=root.getBoundingClientRect(),style=getComputedStyle(root);
 const size=(value:string,fallback:number)=>/^\d+(?:\.\d+)?px$/.test(value)?parseFloat(value):fallback;
 return {root,record,box,before:root.style.cssText,limits:{
  minWidth:size(style.minWidth,1), minHeight:size(style.minHeight,1),
  maxWidth:Math.max(box.width,size(style.maxWidth,innerWidth)),
  maxHeight:Math.max(box.height,size(style.maxHeight,innerHeight)),
 }};
}
function seamNeighbor(root:HTMLElement,box:Rect,edge:keyof typeof opposite,x:number,y:number){
 const horizontal=edge==='e'||edge==='w', forward=edge==='e'||edge==='s';
 const boundary=horizontal?box.left+(forward?box.width:0):box.top+(forward?box.height:0);
 for(const [other,record] of resizable){
  if(other===root||!other.isConnected)continue;
  const rect=other.getBoundingClientRect();
  if(!rect.width||!rect.height)continue;
  const oppositeBoundary=horizontal?rect.left+(forward?0:rect.width):rect.top+(forward?0:rect.height);
  const position=horizontal?y:x, start=horizontal?rect.top:rect.left, extent=horizontal?rect.height:rect.width;
  if(Math.abs(boundary-oppositeBoundary)<=1&&position>=start&&position<=start+extent&&getComputedStyle(other).visibility!=='hidden')return {root:other,record,box:rect};
 }
}
// A corner occupies one quadrant. A straight side through a T occupies two.
// Reject overlapping quadrants so stacked windows never join the pickup.
function quadrants(box:Rect,x:number,y:number){
 const dx=x-box.left,dy=y-box.top;
 if(dx < -1||dy < -1||dx>box.width+1||dy>box.height+1)return 0;
 const columns=dx<=1?10:dx>=box.width-1?5:15;
 const rows=dy<=1?12:dy>=box.height-1?3:15;
 return columns&rows;
}
function sharedCorner(root:HTMLElement,box:Rect,event:PointerEvent){
 const begin=windowPickup(root);if(!begin)return;
 const x=event.clientX,y=event.clientY;
 const nearby=[{root,box,record:resizable.get(root)!}];
 for(const [other,record] of resizable){
  if(other===root||!other.isConnected||other.hidden||!windowPickup(other))continue;
  const rect=other.getBoundingClientRect();
  if(!rect.width||!rect.height||x<rect.left-11||x>rect.left+rect.width+11||y<rect.top-11||y>rect.top+rect.height+11)continue;
  if(getComputedStyle(other).visibility!=='hidden')nearby.push({root:other,box:rect,record});
 }
 if(nearby.length<2)return;
 for(const {box:b} of nearby){
  const cx=b.left+(x>b.left+b.width/2?b.width:0),cy=b.top+(y>b.top+b.height/2?b.height:0);
  if(Math.abs(x-cx)>10||Math.abs(y-cy)>10)continue;
  let occupied=quadrants(box,cx,cy);
  if(!occupied||occupied===15)continue;
  let corners=(occupied&(occupied-1))===0?1:0;
  const peers:typeof nearby=[];
  for(const entry of nearby){
   const mask=quadrants(entry.box,cx,cy);
   if(!mask||(occupied&mask))continue;
   occupied|=mask;
   if((mask&(mask-1))===0)corners++;
   peers.push(entry);
  }
  if(corners>=2)return {
   count:peers.length+1,
   start:()=>begin(event,peers.map(peer=>({...peer,before:peer.root.style.cssText})))
  };
 }
}
function applyResize(root:HTMLElement,box:Rect){
 Object.assign(root.style,{left:`${box.left}px`,top:`${box.top}px`,right:'auto',width:`${box.width}px`,height:`${box.height}px`});
}
export function resizeSymmetry(box:Rect,view:Rect,neighbors:Iterable<Rect>=[]){
 const right=box.left+box.width,bottom=box.top+box.height;
 const mode={x:box.left>view.left+1&&right<view.left+view.width-1,y:box.top>view.top+1&&bottom<view.top+view.height-1};
 for(const other of neighbors){
  if(other.width<=0||other.height<=0)continue;
  const r=other.left+other.width,b=other.top+other.height;
  if(mode.x&&Math.min(bottom,b)>Math.max(box.top,other.top)&&(Math.abs(right-other.left)<=1||Math.abs(box.left-r)<=1))mode.x=false;
  if(mode.y&&Math.min(right,r)>Math.max(box.left,other.left)&&(Math.abs(bottom-other.top)<=1||Math.abs(box.top-b)<=1))mode.y=false;
  if(!mode.x&&!mode.y)break;
 }
 return mode;
}
function* visibleResizeNeighbors(root:HTMLElement){
 for(const other of resizable.keys()){
  if(other===root||!other.isConnected||getComputedStyle(other).visibility==='hidden')continue;
  yield other.getBoundingClientRect();
 }
}
export function windowResize(root:HTMLElement,record:(before:string)=>void){
 const controller=new AbortController(),signal=controller.signal;
 resizable.set(root,record);
 // Resize hits are viewport-relative to the frame, independent of scrolling.
 // No child handles or separate scroll container are needed.
 let active:{pointer:number;corner:ResizeDirection;primary:ReturnType<typeof pickup>;neighbor?:ReturnType<typeof pickup>;symmetric:{x:boolean;y:boolean};x:number;y:number;released:boolean;pressedAt:number}|undefined;
 const cursor=(corner?:ResizeDirection|number)=>{
  const value=typeof corner==='number'?'group-'+corner:corner?(corner==='n'||corner==='s'?'ns':corner==='w'||corner==='e'?'ew':corner==='nw'||corner==='se'?'nwse':'nesw'):null;
  if(root.getAttribute('data-spatial-resize-cursor')===value)return;
  if(value)root.setAttribute('data-spatial-resize-cursor',value);
  else root.removeAttribute('data-spatial-resize-cursor');
 };
 const hit=(event:PointerEvent)=>{
  const box=root.getBoundingClientRect(),contour=visibleContour(box,windowViewport());
  const corner=resizeEdge(contour,event.clientX,event.clientY);
  if(!corner)return;
  // The lower frame corners retain their reserved resize area even over
  // scrolled content. Title-bar controls take precedence at upper corners.
  if((corner.length===1||corner.startsWith('n'))&&event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role=button],[role=combobox]'))return;
  return sharedCorner(root,box,event)??corner;
 };
 root.addEventListener('pointerdown',event=>{
  if(active||event.button!==0)return;
  const corner=hit(event);if(!corner)return;
  if(typeof corner==='object'){
   cursor();corner.start();event.stopImmediatePropagation();return;
  }
  const primary=pickup(root,record);
  const view=windowViewport(), fitted=fitWindowToViewport(primary.box,view);
  const jumped=fitted.left!==primary.box.left||fitted.top!==primary.box.top||fitted.width!==primary.box.width||fitted.height!==primary.box.height;
  const adjacent=!jumped&&corner in opposite?seamNeighbor(root,primary.box,corner as keyof typeof opposite,event.clientX,event.clientY):undefined;
  const neighbor=adjacent?pickup(adjacent.root,adjacent.record):undefined;
  if(jumped){
   primary.box=fitted;
   applyResize(root,fitted);
  }
  const symmetric=neighbor?{x:false,y:false}:resizeSymmetry(primary.box,view,visibleResizeNeighbors(root));
  if(!neighbor){
   const box=primary.box, x=box.left+box.width/2, y=box.top+box.height/2;
   primary.limits.maxWidth=Math.min(primary.limits.maxWidth,symmetric.x?2*Math.min(x-view.left,view.left+view.width-x):corner.includes('w')?box.left+box.width-view.left:view.left+view.width-box.left);
   primary.limits.maxHeight=Math.min(primary.limits.maxHeight,symmetric.y?2*Math.min(y-view.top,view.top+view.height-y):corner.includes('n')?box.top+box.height-view.top:view.top+view.height-box.top);
   primary.limits.minWidth=Math.min(primary.limits.minWidth,primary.limits.maxWidth);
   primary.limits.minHeight=Math.min(primary.limits.minHeight,primary.limits.maxHeight);
  }
  active={released:false,pressedAt:performance.now(),pointer:event.pointerId,corner,primary,neighbor,symmetric,x:event.clientX,y:event.clientY};
  event.preventDefault();event.stopImmediatePropagation();
  cursor(corner);
 },{capture:true,signal});
 root.addEventListener('pointermove',event=>{if(active)return;const target=event.buttons?undefined:hit(event);cursor(typeof target==='object'?target.count:target);},{capture:true,signal});
 window.addEventListener('pointermove',event=>{
  if(!active)return;
  const {primary,neighbor,corner}=active;
  if(!root.isConnected||neighbor&&!neighbor.root.isConnected){finish(true);return;}
  let dx=event.clientX-active.x,dy=event.clientY-active.y;
  event.preventDefault();event.stopImmediatePropagation();
  if(neighbor){
   const horizontal=corner==='e'||corner==='w',forward=corner==='e'||corner==='s';
   const dimension=horizontal?'width':'height',min=horizontal?'minWidth':'minHeight',max=horizontal?'maxWidth':'maxHeight';
   const delta=(horizontal?dx:dy)*(forward?1:-1);
   const low=Math.max(primary.limits[min]-primary.box[dimension],neighbor.box[dimension]-neighbor.limits[max]);
   const high=Math.min(primary.limits[max]-primary.box[dimension],neighbor.box[dimension]-neighbor.limits[min]);
   const movement=Math.max(low,Math.min(high,delta))*(forward?1:-1);
   dx=horizontal?movement:0;dy=horizontal?0:movement;
   applyResize(neighbor.root,resizeFromCorner(neighbor.box,opposite[corner as keyof typeof opposite],dx,dy,neighbor.limits));
  }
  applyResize(root,resizeFromCorner(primary.box,corner,dx,dy,primary.limits,active.symmetric));
 },{capture:true,signal});
 function finish(cancel:boolean){
  if(!active)return;
  const {primary,neighbor}=active;active=undefined;cursor();
  const participants=neighbor?[primary,neighbor]:[primary];
  if(cancel){
   for(const entry of participants)entry.root.style.cssText=entry.before;
   return;
  }
  universalHistory.transaction(()=>{
   for(const entry of participants)if(entry.root.isConnected&&entry.root.style.cssText!==entry.before)entry.record(entry.before);
  });
 }
 const consume=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();};
 window.addEventListener('pointerup',event=>{if(active&&event.button===0){consume(event);if(performance.now()-active.pressedAt>=200)finish(false);else active.released=true;}},{capture:true,signal});
 window.addEventListener('pointerdown',event=>{if(active&&active.released&&event.button===0){consume(event);finish(false);}},{capture:true,signal});
 window.addEventListener('keydown',event=>{if(active&&(event.code==='CapsLock'||event.key==='CapsLock')){finish(true);return;}if(active&&(event.key==='Escape'||event.key==='Enter')){consume(event);finish(event.key==='Escape');}},{capture:true,signal});
 window.addEventListener('pointerout',event=>{if(active?.released&&event.relatedTarget===null)finish(false);},{capture:true,signal});
 window.addEventListener('pointercancel',()=>finish(true),{capture:true,signal});
 window.addEventListener('blur',()=>finish(true),{signal});
 root.addEventListener('pointerleave',()=>{if(!active)cursor();},{signal});
 return()=>{finish(true);resizable.delete(root);controller.abort();cursor();};
}
