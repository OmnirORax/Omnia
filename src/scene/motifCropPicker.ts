import {MOTIF_LASSO_LIMIT,type MotifPoint,type MotifRect} from '../properties/pixelMotifs.ts';
import {panel} from '../ui/panel.ts';

export async function openMotifCropPicker(blob:Blob,initial:MotifRect|undefined,active:()=>boolean,commit:(rect:MotifRect,polygon?:readonly MotifPoint[])=>void,closed:()=>void,lasso=false,initialPolygon?:readonly MotifPoint[]){
 const url=URL.createObjectURL(blob),image=new Image();
 image.src=url;
 try{await image.decode();}catch(error){URL.revokeObjectURL(url);throw error;}
 if(!active()){URL.revokeObjectURL(url);return;}
 const view=panel(lasso?'Motif lasso':'Motif crop',()=>{image.removeAttribute('src');URL.revokeObjectURL(url);closed();});
 const area=document.createElement('div'),outline=document.createElement('div'),apply=document.createElement('button');
 view.root.classList.add('motif-crop-panel');
 area.className='motif-crop-area';outline.className='motif-crop-selection';image.alt=lasso?'Trace a region on the source image':'Drag across the source image to select a crop';image.draggable=false;
 const ns='http://www.w3.org/2000/svg',overlay=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'polygon');
 overlay.classList.add('motif-lasso-selection');overlay.setAttribute('viewBox','0 0 1 1');overlay.setAttribute('preserveAspectRatio','none');
 path.setAttribute('vector-effect','non-scaling-stroke');overlay.append(path);
 apply.textContent=lasso?'Apply lasso':'Apply crop';apply.type='button';area.append(image,lasso?overlay:outline);view.body.append(area,apply);
 let rect:MotifRect=initial??[0,0,1,1],polygon=initialPolygon,trace:MotifPoint[]=[];
 let start:{x:number;y:number;pointer:number;previous:MotifRect}|undefined;
 function render(){
  const [x,y,width,height]=rect;
  Object.assign(outline.style,{left:`${x*100}%`,top:`${y*100}%`,width:`${width*100}%`,height:`${height*100}%`});
  if(lasso)path.setAttribute('points',(start?trace:polygon??[]).map(([x,y])=>`${x},${y}`).join(' '));
  apply.disabled=!width||!height||!!start||lasso&&!polygon;
 }
 function point(event:PointerEvent){
  const {left,top,width,height}=area.getBoundingClientRect();
  return {x:Math.max(0,Math.min(1,(event.clientX-left)/width)),y:Math.max(0,Math.min(1,(event.clientY-top)/height))};
 }
 area.onpointerdown=event=>{
  if(event.button!==0||start)return;
  event.preventDefault();
  start={...point(event),pointer:event.pointerId,previous:rect};rect=[start.x,start.y,0,0];trace=[[start.x,start.y]];
  area.setPointerCapture(event.pointerId);render();
 };
 function move(event:PointerEvent,end=false){
  if(start?.pointer!==event.pointerId)return;
  const {x,y}=point(event);
  if(lasso){
   const [px,py]=trace[trace.length-1];
   if(x===px&&y===py||!end&&Math.hypot(x-px,y-py)<.003)return;
   if(trace.length>=MOTIF_LASSO_LIMIT)trace=trace.filter((_,i)=>i%2===0);
   trace.push([x,y]);render();return;
  }
  rect=[Math.min(start.x,x),Math.min(start.y,y),Math.abs(start.x-x),Math.abs(start.y-y)];render();
 }
 area.onpointermove=event=>move(event);
 area.onpointerup=event=>{
  if(start?.pointer!==event.pointerId)return;
  move(event,true);
  if(lasso&&trace.length>=3){
   const xs=trace.map(([x])=>x),ys=trace.map(([,y])=>y);
   const left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top;
   if(width>.003&&height>.003){rect=[left,top,width,height];polygon=trace;}
  }
  if(!rect[2]||!rect[3])rect=start.previous;
  start=undefined;render();
 };
 area.onlostpointercapture=event=>{
  if(start?.pointer!==event.pointerId)return;
  rect=start.previous;start=undefined;render();
 };
 apply.onclick=()=>{if(active())commit(rect,lasso?polygon:undefined);view.close();};
 render();
 return ()=>{if(view.root.isConnected)view.close();};
}
