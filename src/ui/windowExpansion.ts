import {windowViewport} from './windowViewport.ts';

type Rect=Pick<DOMRect,'left'|'top'|'width'|'height'>;
const right=(r:Rect)=>r.left+r.width,bottom=(r:Rect)=>r.top+r.height;
const same=(a:Rect,b:Rect)=>Math.abs(a.left-b.left)<1&&Math.abs(a.top-b.top)<1&&Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1;

/** Largest unobstructed rectangle at the window's current center. If its center
 * is already covered, take the nearest free rectangle instead. Click-time only. */
export function availableWindowBounds(view:Rect,current:Rect,windows:readonly Rect[],minimum={width:24,height:24}):Rect|undefined{
 const obstacles=windows.filter(r=>r.width>0&&r.height>0&&r.left<right(view)&&right(r)>view.left&&r.top<bottom(view)&&bottom(r)>view.top).sort((a,b)=>a.top-b.top);
 const edges=[...new Set([view.left,right(view),...obstacles.flatMap(r=>[Math.max(view.left,r.left),Math.min(right(view),right(r))])])].sort((a,b)=>a-b);
 const x=current.left+current.width/2,y=current.top+current.height/2;
 let best:Rect|undefined,distance=Infinity,area=0;
 const offer=(left:number,top:number,width:number,height:number)=>{
  if(width<minimum.width||height<minimum.height)return; // Keep the expansion button accessible.
  const d=Math.hypot(left+width/2-x,top+height/2-y),a=width*height;
  // Prefer the most usable space; use proximity only to break equal-area ties.
  if(a>area||a===area&&d<distance){best={left,top,width,height};distance=d;area=a;}
 };
 // A maximal empty rectangle has its edges on a window or viewport edge.
 // For each horizontal interval, merge the obstructed vertical intervals.
 for(let l=0;l<edges.length-1;l++)for(let r=l+1;r<edges.length;r++){
  const left=edges[l],end=edges[r],width=end-left;
  if(width<minimum.width)continue;
  let top=view.top;
  for(const window of obstacles){
   if(window.left>=end||right(window)<=left)continue;
   if(window.top>top)offer(left,top,width,window.top-top);
   top=Math.max(top,bottom(window));
   if(top>=bottom(view))break;
  }
  offer(left,top,width,bottom(view)-top);
 }
 return best;
}

/** Center the remembered normal-size window inside the largest available rectangle. */
export function centeredWindowBounds(available:Rect,normal:Rect):Rect{
 const width=Math.min(normal.width,available.width),height=Math.min(normal.height,available.height);
 return {left:available.left+(available.width-width)/2,top:available.top+(available.height-height)/2,width,height};
}

/** Read the window's CSS-defined normal size without relying on the previous toggle's closure. */
function naturalWindowBounds(root:HTMLElement):{bounds:Rect;maxWidth:string;maxHeight:string}{
 const style=root.style,inline=style.cssText;
 for(const property of ['left','top','right','bottom','width','height','min-width','min-height','max-width','max-height'])style.removeProperty(property);
 const rect=root.getBoundingClientRect(),computed=getComputedStyle(root),maxWidth=computed.maxWidth,maxHeight=computed.maxHeight;
 style.cssText=inline;
 return {bounds:{left:rect.left,top:rect.top,width:rect.width,height:rect.height},maxWidth,maxHeight};
}

/** Three-state cycle: normal, unobstructed expansion, full viewport cover. */
export function createWindowExpansion(root:HTMLElement,viewport:()=>Rect,record:(before:string)=>void){
 let expanded=false,normalBounds:Rect|undefined,normalMaxWidth:string|undefined,normalMaxHeight:string|undefined;
 return ()=>{
  const exitingCover=temporaryExpansion?.cover&&temporaryExpansion.root===root;
  if(temporaryExpansion)restoreCollateralExpansion();
  const view=viewport(),current=root.getBoundingClientRect();
  const neighbors=Array.from(document.querySelectorAll<HTMLElement>('[data-registered-window]'))
   .filter(other=>other!==root&&!other.contains(root)&&!root.contains(other)&&other.isConnected&&getComputedStyle(other).visibility!=='hidden')
   .map(other=>other.getBoundingClientRect());
  const available=availableWindowBounds(view,current,neighbors);
  if(!available)return;
  // Geometry is authoritative: closure state is lost on reload, but the
  // expanded rectangle remains in the DOM. Recover the normal size from CSS
  // when no pre-expansion geometry was captured in this page lifetime.
  const collapsing=expanded||same(current,available);
  if(collapsing&&!exitingCover){temporarilyExpand(root,view,visibleExpansionSiblings(root),true);return;}
  const natural=collapsing&&!normalBounds?naturalWindowBounds(root):undefined;
  const normal=normalBounds??natural?.bounds??current;
  const target=collapsing?centeredWindowBounds(available,{...normal,width:view.width/3}):available;
  if(same(current,target)){
   // Keep the remembered normal geometry and max-width state coherent even
   // when the requested transition happens to be geometrically a no-op.
   if(collapsing){root.style.maxWidth=normalMaxWidth??natural?.maxWidth??'';root.style.maxHeight=normalMaxHeight??natural?.maxHeight??'';expanded=false;normalBounds=undefined;normalMaxWidth=undefined;normalMaxHeight=undefined;}
   else {expanded=true;normalBounds??=current;normalMaxWidth??=root.style.maxWidth??'';normalMaxHeight??=root.style.maxHeight??'';}
   return;
  }
  const before=root.style.cssText;
  if(collapsing){
   Object.assign(root.style,{left:`${target.left}px`,top:`${target.top}px`,right:'auto',width:`${target.width}px`,height:`${target.height}px`,minWidth:'0px',minHeight:'0px',maxWidth:normalMaxWidth??natural?.maxWidth??'',maxHeight:normalMaxHeight??natural?.maxHeight??''});
   expanded=false;normalBounds=undefined;normalMaxWidth=undefined;normalMaxHeight=undefined;
  }else{
   normalMaxWidth=root.style.maxWidth??'';normalMaxHeight=root.style.maxHeight??'';
   Object.assign(root.style,{left:`${target.left}px`,top:`${target.top}px`,right:'auto',width:`${target.width}px`,height:`${target.height}px`,minWidth:'0px',minHeight:'0px',maxWidth:'none',maxHeight:'none'});
   expanded=true;normalBounds=current;
  }
  record(before);
 };
}

/** Activate the document panel's dedicated maximize/center control. */
export function activateWindowExpansion(root:Pick<HTMLElement,'querySelector'>|null|undefined):boolean{
 const button=root?.querySelector<HTMLButtonElement>('button[aria-label="Toggle window expansion"]');
 if(!button)return false;
 button.click();return true;
}

/** Visible sibling windows are the same obstacles used by maximize/expand. */
export function otherWindowBounds(root:HTMLElement):Rect[]{
 return Array.from(document.querySelectorAll<HTMLElement>('[data-registered-window]'))
  .filter(other=>other!==root&&!other.contains(root)&&!root.contains(other)&&other.isConnected&&getComputedStyle(other).visibility!=='hidden')
  .map(other=>other.getBoundingClientRect());
}

/** Snap horizontally to the edge of the largest unobstructed region, using
 * exactly the same partitioning as window expansion. */
export function horizontalWindowEdge(view:Rect,current:Rect,edge:'left'|'right',windows:readonly Rect[]=[]):Rect{
 const available=availableWindowBounds(view,current,windows)??view;
 return {...current,left:edge==='left'?available.left:available.left+available.width-current.width};
}

/** Reserve a newcomer column, proportionally compressing existing windows. Opening-time only. */
export function newcomerWindowBounds(view:Rect,current:Rect,windows:readonly Rect[]):{existing:Rect[];newcomer:Rect}|undefined{
 if(!windows.length)return;
 if(availableWindowBounds(view,current,windows,{width:Math.min(current.width,view.width),height:Math.min(current.height,view.height)}))return;
 const width=Math.min(current.width,view.width/(windows.length+1));
 const total=windows.reduce((sum,r)=>sum+r.width,0);
 const scale=Math.min(1,(view.width-width)/total);
 let left=view.left;
 const existing=windows.map(r=>{const next={left,top:view.top,width:r.width*scale,height:view.height};left+=next.width;return next;});
 return {existing,newcomer:{left,top:view.top,width,height:view.height}};
}

/** Bounding rectangle of the selected pair, with only intersecting siblings hidden. */
export function collateralWindowBounds(source:Rect,target:Rect,others:readonly Rect[]){
 const left=Math.min(source.left,target.left),top=Math.min(source.top,target.top);
 const bounds={left,top,width:Math.max(right(source),right(target))-left,height:Math.max(bottom(source),bottom(target))-top};
 return {bounds,collateral:others.map((r,i)=>({r,i})).filter(({r})=>r.width>0&&r.height>0&&r.left<right(bounds)&&right(r)>left&&r.top<bottom(bounds)&&bottom(r)>top).map(({i})=>i)};
}
let selectedExpansion:HTMLElement|undefined;
let temporaryExpansion:{root:HTMLElement;geometry:string;hidden:HTMLElement[];cover:boolean}|undefined;
export function restoreCollateralExpansion(includeCover=true):boolean{
 if(!includeCover&&temporaryExpansion?.cover)return false;
 const state=temporaryExpansion;
 if(!state){if(!selectedExpansion)return false;selectedExpansion=undefined;return true;}
 temporaryExpansion=undefined;selectedExpansion=undefined;
 state.root.style.cssText=state.geometry;
 if(state.cover)state.root.removeAttribute('data-window-screen-cover');
 for(const other of state.hidden)other.removeAttribute('data-window-collateral-hidden');
 return true;
}
export function selectCollateralExpansion(root:HTMLElement|undefined):boolean{
 if(temporaryExpansion)restoreCollateralExpansion();
 if(!root||!root.matches(':hover')||!root.querySelector('button[aria-label="Toggle window expansion"]'))return false;
 if(!selectedExpansion?.isConnected){selectedExpansion=root;return true;}
 const source=selectedExpansion;
 if(source===root){selectedExpansion=undefined;return true;}
 if(source.contains(root)||root.contains(source))return false;
 selectedExpansion=undefined;
 const siblings=visibleExpansionSiblings(source);
 const {bounds,collateral}=collateralWindowBounds(source.getBoundingClientRect(),root.getBoundingClientRect(),siblings.map(other=>other.getBoundingClientRect()));
 const hidden=collateral.map(i=>siblings[i]);
 return temporarilyExpand(source,bounds,hidden);
}

function visibleExpansionSiblings(root:HTMLElement){
 return Array.from(document.querySelectorAll<HTMLElement>('[data-registered-window]')).filter(other=>{
  if(other===root||root.contains(other)||other.contains(root)||!other.isConnected)return false;
  const style=getComputedStyle(other);
  return style.visibility!=='hidden'&&style.display!=='none';
 });
}

function temporarilyExpand(root:HTMLElement,bounds:Rect,hidden:HTMLElement[],cover=false){
 temporaryExpansion={root,geometry:root.style.cssText,hidden,cover};
 for(const other of hidden)other.setAttribute('data-window-collateral-hidden','');
 if(cover)root.setAttribute('data-window-screen-cover','');
 Object.assign(root.style,{left:`${bounds.left}px`,top:`${bounds.top}px`,right:'auto',bottom:'auto',width:`${bounds.width}px`,height:`${bounds.height}px`,minWidth:'0px',minHeight:'0px',maxWidth:'none',maxHeight:'none'});
 return true;
}

/** Toggle the third mode, restoring the exact layout on exit. */
export function toggleWindowScreenCover(root:HTMLElement|undefined):boolean{
 if(temporaryExpansion?.cover&&temporaryExpansion.root.isConnected)return restoreCollateralExpansion();
 if(!root?.isConnected||!root.querySelector('button[aria-label="Toggle window expansion"]'))return false;
 restoreCollateralExpansion();
 return temporarilyExpand(root,windowViewport(),visibleExpansionSiblings(root),true);
}
