type Rect=Pick<DOMRect,'left'|'top'|'width'|'height'>;
const right=(r:Rect)=>r.left+r.width,bottom=(r:Rect)=>r.top+r.height;
const same=(a:Rect,b:Rect)=>Math.abs(a.left-b.left)<1&&Math.abs(a.top-b.top)<1&&Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1;

/** Largest unobstructed rectangle at the window's current center. If its center
 * is already covered, take the nearest free rectangle instead. Click-time only. */
export function availableWindowBounds(view:Rect,current:Rect,windows:readonly Rect[]):Rect|undefined{
 const obstacles=windows.filter(r=>r.width>0&&r.height>0&&r.left<right(view)&&right(r)>view.left&&r.top<bottom(view)&&bottom(r)>view.top).sort((a,b)=>a.top-b.top);
 const edges=[...new Set([view.left,right(view),...obstacles.flatMap(r=>[Math.max(view.left,r.left),Math.min(right(view),right(r))])])].sort((a,b)=>a-b);
 const x=current.left+current.width/2,y=current.top+current.height/2;
 let best:Rect|undefined,distance=Infinity,area=0;
 const offer=(left:number,top:number,width:number,height:number)=>{
  if(width<24||height<24)return; // Keep the expansion button accessible.
  const d=Math.hypot(Math.max(left-x,0,x-left-width),Math.max(top-y,0,y-top-height)),a=width*height;
  if(d<distance||d===distance&&a>area){best={left,top,width,height};distance=d;area=a;}
 };
 // A maximal empty rectangle has its edges on a window or viewport edge.
 // For each horizontal interval, merge the obstructed vertical intervals.
 for(let l=0;l<edges.length-1;l++)for(let r=l+1;r<edges.length;r++){
  const left=edges[l],end=edges[r],width=end-left;
  if(width<24)continue;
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

export function collapseWindowBounds(free:Rect,view:Rect,previous?:Rect):Rect{
 const width=Math.min(free.width,previous?.width??view.width/4),height=Math.min(free.height,previous?.height??free.height);
 return {left:free.left+(free.width-width)/2,top:free.top+(free.height-height)/2,width,height};
}

/** One shared toggle for native panels and edge-only document panels. */
export function createWindowExpansion(root:HTMLElement,viewport:()=>Rect,record:(before:string)=>void,isDocument:()=>boolean){
 let expanded:Rect|undefined,previous:Rect|undefined;
 return ()=>{
  const view=viewport(),current=root.getBoundingClientRect();
  const neighbors=Array.from(document.querySelectorAll<HTMLElement>('.panel[data-registered-window],.floating-window[data-registered-window]'))
   .filter(other=>other!==root&&!other.contains(root)&&!root.contains(other)&&other.isConnected&&getComputedStyle(other).visibility!=='hidden')
   .map(other=>other.getBoundingClientRect());
  const free=availableWindowBounds(view,current,neighbors);
  if(!free)return;
  const collapsing=same(current,expanded??free)||same(current,free);
  const next=collapsing?collapseWindowBounds(free,view,isDocument()?undefined:previous):free;
  if(same(current,next))return;
  const before=root.style.cssText;
  if(collapsing)expanded=undefined;else{previous=current;expanded=next;}
  Object.assign(root.style,{left:`${next.left}px`,top:`${next.top}px`,right:'auto',width:`${next.width}px`,height:`${next.height}px`,minWidth:'0px',minHeight:'0px'});
  record(before);
 };
}
