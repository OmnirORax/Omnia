/** CSS layout coordinates of the visible browser surface, including page zoom. */
export function windowViewport(){
 const v=globalThis.visualViewport;
 return {left:v?.offsetLeft??0,top:v?.offsetTop??0,width:v?.width??innerWidth,height:v?.height??innerHeight};
}

type Viewport=ReturnType<typeof windowViewport>;
export function fitWindowToViewport(box:Viewport,view:Viewport):Viewport{
 const width=Math.min(box.width,view.width),height=Math.min(box.height,view.height);
 return {
  left:Math.max(view.left,Math.min(box.left,view.left+view.width-width)),
  top:Math.max(view.top,Math.min(box.top,view.top+view.height-height)),
  width,height,
 };
}

/** Keep the document's frame reachable without freezing its responsive axes. */
export function keepDocumentInViewport(root:HTMLElement,view=windowViewport()){
 const rect=root.getBoundingClientRect(),fit=fitWindowToViewport(rect,view);
 if(fit.left!==rect.left)Object.assign(root.style,{left:`${fit.left}px`,right:'auto'});
 if(fit.top!==rect.top)Object.assign(root.style,{top:`${fit.top}px`,bottom:'auto'});
 if(fit.width!==rect.width)Object.assign(root.style,{width:`${fit.width}px`,minWidth:'0px'});
 if(fit.height!==rect.height)Object.assign(root.style,{height:`${fit.height}px`,minHeight:'0px'});
}

type Geometry={left:string;top:string;width:string;height:string};

/** Scale explicitly positioned windows with the viewport, retaining CSS lengths. */
export function resizeWindowGeometry(style:Geometry,before:Viewport,after:Viewport):Geometry{
 const scale=(value:string,oldSize:number,newSize:number,oldOrigin=0,newOrigin=0)=>{
  if(!/^-?(?:\d+\.?\d*|\.\d+)px$/.test(value)||oldSize<=0)return value;
  return `${(parseFloat(value)-oldOrigin)*newSize/oldSize+newOrigin}px`;
 };
 return {
  left:scale(style.left,before.width,after.width,before.left,after.left),
  top:scale(style.top,before.height,after.height,before.top,after.top),
  width:scale(style.width,before.width,after.width),
  height:scale(style.height,before.height,after.height),
 };
}

/** F11 and ordinary browser resizes use the same viewport resize event. */
export function trackWindowViewport(root:HTMLElement){
 let previous=windowViewport();
 const resize=()=>{
  const next=windowViewport();
  if(next.width===previous.width&&next.height===previous.height&&next.left===previous.left&&next.top===previous.top)return;
  if(root.isConnected){
   // CSS-sized floating panels also need a starting size. Document
   // panels already have responsive stylesheet dimensions.
   const style=root.style;
   const documentPanel=root.classList.contains('node-document-panel');
   const computed=(!style.width||!style.height)&&!documentPanel?getComputedStyle(root):undefined;
   const geometry=resizeWindowGeometry({
    left:style.left,top:style.top,
    width:style.width||computed?.width||'',
    height:style.height||computed?.height||'',
   },previous,next);
   for(const key of ['left','top','width','height'] as const)if((key==='width'||key==='left'?next.width!==previous.width:next.height!==previous.height)&&root.style[key]!==geometry[key])root.style[key]=geometry[key];
   if(documentPanel&&next.width>0&&next.height>0)keepDocumentInViewport(root,next);
  }
  previous=next;
 };
 const viewport=globalThis.visualViewport;
 window.addEventListener('resize',resize);
 viewport?.addEventListener?.('resize',resize);
 return()=>{
  window.removeEventListener('resize',resize);
  viewport?.removeEventListener?.('resize',resize);
 };
}

// Snapshot the connected free span once at pickup. No layout reads during motion.
export function freeSpan(box:Viewport,view:Viewport,neighbors:Viewport[],horizontal:boolean){
 const start=horizontal?'left':'top',size=horizontal?'width':'height';
 const cross=horizontal?'top':'left',span=horizontal?'height':'width';
 let low=view[start],high=low+view[size];
 for(const other of neighbors){
  if(other.width<=0||other.height<=0||other[cross]>=box[cross]+box[span]||other[cross]+other[span]<=box[cross])continue;
  if(other[start]>=box[start]+box[size])high=Math.min(high,other[start]);
  if(other[start]+other[size]<=box[start])low=Math.max(low,other[start]+other[size]);
 }
 return {low,high};
}

/** Gesture values stay synchronous for slider math. Paint only the latest bounds
 * per frame, flushing before history takes its snapshot and dropping on Escape. */
export function windowGeometryFrame(apply:()=>void){
 let pending:number|undefined;
 function paint(){pending=undefined;apply();}
 return {
  request(){
   if(pending!==undefined)return;
   if(typeof requestAnimationFrame==='undefined')paint();
   else pending=requestAnimationFrame(paint);
  },
  finish(cancel:boolean){
   if(pending===undefined)return;
   cancelAnimationFrame(pending);pending=undefined;
   if(!cancel)apply();
  }
 };
}
