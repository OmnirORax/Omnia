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
type Edge=Exclude<ResizeDirection,Corner>;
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
type Participant=ReturnType<typeof pickup>&{direction:ResizeDirection};
type Range={low:number;high:number};
function sharedLimits(entries:Participant[],view:Rect,horizontal:boolean):Range{
 const axis=horizontal?'left':'top',size=horizontal?'width':'height';
 const min=horizontal?'minWidth':'minHeight',max=horizontal?'maxWidth':'maxHeight';
 let low=-Infinity,high=Infinity;
 for(const {box,limits,direction} of entries){
  const forward=direction.includes(horizontal?'e':'s');
  if(!forward&&!direction.includes(horizontal?'w':'n'))continue;
  const edge=box[axis]+(forward?box[size]:0);
  const shrink=Math.max(0,box[size]-limits[min]),grow=limits[max]-box[size];
  low=Math.max(low,Math.min(0,view[axis]-edge),forward?-shrink:-grow);
  high=Math.min(high,Math.max(0,view[axis]+view[size]-edge),forward?grow:shrink);
 }
 return {low,high};
}
// Follow positive-length contacts across a divider. A spanning side connects
// both halves of a T, while a point contact alone never extends a straight drag.
function seamParticipants(primary:Participant,edge:Edge){
 const horizontal=edge==='e'||edge==='w',axis=horizontal?'left':'top',size=horizontal?'width':'height';
 const cross=horizontal?'top':'left',span=horizontal?'height':'width';
 const boundary=primary.box[axis]+(edge==='e'||edge==='s'?primary.box[size]:0);
 const entries=[primary],candidates=[];
 for(const [root,record] of resizable){
  if(root===primary.root||!root.isConnected||root.hidden)continue;
  const box=root.getBoundingClientRect();
  if(!box.width||!box.height)continue;
  const direction:Edge|undefined=Math.abs(box[axis]-boundary)<=1?(horizontal?'w':'n'):
   Math.abs(box[axis]+box[size]-boundary)<=1?(horizontal?'e':'s'):undefined;
  if(direction&&getComputedStyle(root).visibility!=='hidden')candidates.push({root,record,box,direction} as const);
 }
 const overlaps=(a:Rect,b:Rect)=>Math.min(a[cross]+a[span],b[cross]+b[span])-Math.max(a[cross],b[cross])>1;
 for(const current of entries){
  for(const item of candidates){
   if(current.direction===item.direction||!overlaps(current.box,item.box))continue;
   if(entries.some(other=>other.direction===item.direction&&overlaps(other.box,item.box)))continue;
   entries.push({...pickup(item.root,item.record),direction:item.direction});
  }
 }
 return entries;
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
  if(!rect.width||!rect.height||x<rect.left-21||x>rect.left+rect.width+21||y<rect.top-21||y>rect.top+rect.height+21)continue;
  if(getComputedStyle(other).visibility!=='hidden')nearby.push({root:other,box:rect,record});
 }
 if(nearby.length<2)return;
 for(const {box:b} of nearby){
  const cx=b.left+(x>b.left+b.width/2?b.width:0),cy=b.top+(y>b.top+b.height/2?b.height:0);
  const distance=Math.max(Math.abs(x-cx),Math.abs(y-cy));
  if(distance>20)continue;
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
  if(corners<2)continue;
  const directions:Record<number,ResizeDirection>={1:'se',2:'sw',4:'ne',8:'nw',3:'s',12:'n',5:'e',10:'w'};
  // The spanning side of a T also controls the perpendicular split on Shift.
  const diagonal=[nearby[0],...peers].map(entry=>directions[quadrants(entry.box,cx,cy)]).find(dir=>dir.length===2)!;
  return {
   inner:distance<=10,count:peers.length+1,diagonal,
   resize:()=>[nearby[0],...peers].map(entry=>({
    ...pickup(entry.root,entry.record),direction:directions[quadrants(entry.box,cx,cy)]
   })),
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
 let active:{entries:Participant[];bounds?:{x:Range;y:Range};symmetric:{x:boolean;y:boolean};x:number;y:number;released:boolean;pressedAt:number}|undefined;
 const cursor=(corner?:ResizeDirection|number)=>{
  const value=typeof corner==='number'?'group-'+corner:corner?(corner==='n'||corner==='s'?'ns':corner==='w'||corner==='e'?'ew':corner==='nw'||corner==='se'?'nwse':'nesw'):null;
  if(root.getAttribute('data-spatial-resize-cursor')===value)return;
  if(value)root.setAttribute('data-spatial-resize-cursor',value);
  else root.removeAttribute('data-spatial-resize-cursor');
 };
 type Hit={corner:ResizeDirection;group?:ReturnType<typeof sharedCorner>};
 let hover:{count:number;diagonal:ResizeDirection}|undefined;
 const hit=(event:PointerEvent):Hit|undefined=>{
  const box=root.getBoundingClientRect(),contour=visibleContour(box,windowViewport());
  const corner=resizeEdge(contour,event.clientX,event.clientY);
  if(!corner)return;
  // The lower frame corners retain their reserved resize area even over
  // scrolled content. Title-bar controls take precedence at upper corners.
  if((corner.length===1||corner.startsWith('n'))&&event.target instanceof Element&&event.target.closest('button,input,select,textarea,a,[role=button],[role=combobox]'))return;
  return {corner,group:sharedCorner(root,box,event)};
 };
 root.addEventListener('pointerdown',event=>{
  if(active||event.button!==0)return;
  hover=undefined;
  const target=hit(event);if(!target)return;
  const {group}=target;
  if(group?.inner&&!event.shiftKey){
   cursor();group.start();event.stopImmediatePropagation();return;
  }
  // Choose once at pickup. Releasing Shift during a resize cannot turn it into a move.
  const corner=group?.inner?group.diagonal:target.corner,view=windowViewport();
  let entries=corner.length===2?group?.resize():undefined;
  if(!entries){
   const entry:Participant={...pickup(root,record),direction:corner};
   entries=corner.length===1?seamParticipants(entry,corner as Edge):[entry];
  }
  const primary=entries[0];
  const bounds=entries.length>1?{x:sharedLimits(entries,view,true),y:sharedLimits(entries,view,false)}:undefined;
  let symmetric={x:false,y:false};
  if(!bounds){
   const fitted=fitWindowToViewport(primary.box,view);
   if(fitted.left!==primary.box.left||fitted.top!==primary.box.top||fitted.width!==primary.box.width||fitted.height!==primary.box.height){
    primary.box=fitted;
    applyResize(root,fitted);
   }
   symmetric=resizeSymmetry(primary.box,view,visibleResizeNeighbors(root));
   const box=primary.box, x=box.left+box.width/2, y=box.top+box.height/2;
   primary.limits.maxWidth=Math.min(primary.limits.maxWidth,symmetric.x?2*Math.min(x-view.left,view.left+view.width-x):corner.includes('w')?box.left+box.width-view.left:view.left+view.width-box.left);
   primary.limits.maxHeight=Math.min(primary.limits.maxHeight,symmetric.y?2*Math.min(y-view.top,view.top+view.height-y):corner.includes('n')?box.top+box.height-view.top:view.top+view.height-box.top);
   primary.limits.minWidth=Math.min(primary.limits.minWidth,primary.limits.maxWidth);
   primary.limits.minHeight=Math.min(primary.limits.minHeight,primary.limits.maxHeight);
  }
  active={released:false,pressedAt:performance.now(),entries,bounds,symmetric,x:event.clientX,y:event.clientY};
  event.preventDefault();event.stopImmediatePropagation();
  cursor(corner);
 },{capture:true,signal});
 root.addEventListener('pointermove',event=>{
  if(active)return;
  const target=event.buttons?undefined:hit(event),group=target?.group;
  hover=group?.inner?{count:group.count,diagonal:group.diagonal}:undefined;
  cursor(hover?(event.shiftKey?hover.diagonal:hover.count):target?.corner);
 },{capture:true,signal});
 const modifier=(event:KeyboardEvent)=>{
  if(hover&&event.key==='Shift'&&!event.repeat)cursor(event.shiftKey?hover.diagonal:hover.count);
 };
 window.addEventListener('keydown',modifier,{capture:true,signal});
 window.addEventListener('keyup',modifier,{capture:true,signal});
 window.addEventListener('pointermove',event=>{
  if(!active)return;
  const {entries,bounds,symmetric}=active;
  if(entries.some(entry=>!entry.root.isConnected||entry.root.hidden)){finish(true);return;}
  let dx=event.clientX-active.x,dy=event.clientY-active.y;
  event.preventDefault();event.stopImmediatePropagation();
  if(bounds){
   dx=Math.max(bounds.x.low,Math.min(bounds.x.high,dx));
   dy=Math.max(bounds.y.low,Math.min(bounds.y.high,dy));
  }
  for(const {root,box,direction,limits} of entries)applyResize(root,resizeFromCorner(box,direction,dx,dy,limits,symmetric));
 },{capture:true,signal});
 function finish(cancel:boolean){
  if(!active)return;
  const participants=active.entries;active=undefined;cursor();
  if(participants.some(entry=>!entry.root.isConnected||entry.root.hidden))cancel=true;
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
 window.addEventListener('blur',()=>{hover=undefined;finish(true);cursor();},{signal});
 root.addEventListener('pointerleave',()=>{hover=undefined;if(!active)cursor();},{signal});
 return()=>{finish(true);resizable.delete(root);controller.abort();cursor();};
}
