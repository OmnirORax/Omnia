/** CSS layout coordinates of the visible browser surface, including page zoom. */
export function windowViewport(){
 const v=globalThis.visualViewport;
 return {left:v?.offsetLeft??0,top:v?.offsetTop??0,width:v?.width??innerWidth,height:v?.height??innerHeight};
}

type View=ReturnType<typeof windowViewport>;
type Pixels={left:string;top:string;width:string;height:string};
/** Preserve viewport-relative geometry without replacing responsive CSS lengths. */
export function adaptWindowPixels(style:Pixels,before:View,after:View):Pixels{
 const scale=(value:string,oldSize:number,newSize:number,oldOrigin=0,newOrigin=0)=>
  /^-?\\d+(?:\\.\\d+)?px$/.test(value)&&oldSize>0?String((parseFloat(value)-oldOrigin)*newSize/oldSize+newOrigin)+'px':value;
 return {left:scale(style.left,before.width,after.width,before.left,after.left),top:scale(style.top,before.height,after.height,before.top,after.top),width:scale(style.width,before.width,after.width),height:scale(style.height,before.height,after.height)};
}
export function trackWindowViewport(root:HTMLElement){
 let previous=windowViewport();
 const resize=()=>{
  const next=windowViewport();
  if(next.width===previous.width&&next.height===previous.height&&next.left===previous.left&&next.top===previous.top)return;
  if(root.isConnected){const geometry=adaptWindowPixels(root.style,previous,next);for(const key of ['left','top','width','height'] as const)if(root.style[key]!==geometry[key])root.style[key]=geometry[key];}
  previous=next;
 };
 window.addEventListener('resize',resize);
 return()=>window.removeEventListener('resize',resize);
}
