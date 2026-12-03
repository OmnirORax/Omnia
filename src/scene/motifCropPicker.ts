import {encodeMotifBits,MOTIF_LASSO_LIMIT,MOTIF_MASK_EDGE,type MotifCrop,type MotifPoint,type MotifRect} from '../properties/pixelMotifs.ts';
import {panel} from '../ui/panel.ts';
import {rasterMotifSelection} from './motifMapper.ts';
import {selectMotifWand} from './motifWand.ts';
import {motifSwatches} from './motifSwatches.ts';
import {motifMembershipDelta} from './motifMembership.ts';
import type {MotifCandidate} from './colorCombo.ts';

export type MotifPickerMode='crop'|'lasso'|'wand';
type Selection=Omit<MotifCrop,'image'>;
type CropColors={
 candidates:(ids?:readonly string[])=>readonly MotifCandidate[];
 subscribe?:(refresh:()=>void)=>()=>void;
 feedback:(message:string)=>void;
};
const full:MotifRect=[0,0,1,1];
function imagePoint(area:HTMLElement,event:MouseEvent){
 const {left,top,width,height}=area.getBoundingClientRect();
 return {x:Math.max(0,Math.min(1,(event.clientX-left)/width)),y:Math.max(0,Math.min(1,(event.clientY-top)/height))};
}

export async function openMotifCropPicker(blob:Blob,initial:Selection|undefined,active:()=>boolean,commit:(selection:Selection)=>void,closed:()=>void,mode:MotifPickerMode,colors?:CropColors){
 const url=URL.createObjectURL(blob),image=new Image();
 image.src=url;
 try{await image.decode();}catch(error){URL.revokeObjectURL(url);throw error;}
 if(!active()){URL.revokeObjectURL(url);return;}
 const lasso=mode==='lasso';
 let stopColors:(()=>void)|undefined;
 const view=panel(mode==='wand'?'Magic wand':lasso?'Motif lasso':'Motif crop',()=>{stopColors?.();image.removeAttribute('src');URL.revokeObjectURL(url);closed();});
 const area=document.createElement('div'),outline=document.createElement('div'),apply=document.createElement('button');
 view.root.classList.add('motif-crop-panel');
 area.className='motif-crop-area';outline.className='motif-crop-selection';image.draggable=false;
 const selection=initial??{rect:full};
 let swatches=selection.swatches;
 if(colors)stopColors=mountCropColors(view.body,colors,()=>swatches,ids=>{swatches=ids;});
 const commitAndClose=(next:Selection)=>{if(active())commit({...next,swatches});view.close();};
 const close=()=>{if(view.root.isConnected)view.close();};
 if(mode==='wand'){
  try{mountWand(view.body,area,image,selection,commitAndClose);}catch(error){view.close();throw error;}
  return close;
 }
 image.alt=lasso?'Trace a region on the source image':'Drag across the source image to select a crop';
 const ns='http://www.w3.org/2000/svg',overlay=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'polygon');
 overlay.classList.add('motif-lasso-selection');overlay.setAttribute('viewBox','0 0 1 1');overlay.setAttribute('preserveAspectRatio','none');
 path.setAttribute('vector-effect','non-scaling-stroke');overlay.append(path);
 apply.textContent=lasso?'Apply lasso':'Apply crop';apply.type='button';area.append(image,lasso?overlay:outline);view.body.append(area,apply);
 let {rect,polygon}=selection;
 let trace:MotifPoint[]=[];
 let start:{x:number;y:number;pointer:number;previous:MotifRect}|undefined;
 function render(){
  const [x,y,width,height]=rect;
  Object.assign(outline.style,{left:`${x*100}%`,top:`${y*100}%`,width:`${width*100}%`,height:`${height*100}%`});
  if(lasso)path.setAttribute('points',(start?trace:polygon??[]).map(([x,y])=>`${x},${y}`).join(' '));
  apply.disabled=!width||!height||!!start||lasso&&!polygon;
 }
 area.onpointerdown=event=>{
  if(event.button!==0||start)return;
  event.preventDefault();
  start={...imagePoint(area,event),pointer:event.pointerId,previous:rect};rect=[start.x,start.y,0,0];trace=[[start.x,start.y]];
  area.setPointerCapture(event.pointerId);render();
 };
 function move(event:PointerEvent,end=false){
  if(start?.pointer!==event.pointerId)return;
  const {x,y}=imagePoint(area,event);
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
 apply.onclick=()=>commitAndClose({rect,polygon:lasso?polygon:undefined,mask:selection.mask});
 render();
 return close;
}

function mountCropColors(host:HTMLElement,colors:CropColors,read:()=>readonly string[]|undefined,write:(ids?:readonly string[])=>void){
 const row=document.createElement('div'),label=document.createElement('div'),reset=document.createElement('button');
 label.textContent='Crop colors';reset.textContent='Use image colors';reset.type='button';
 const swatches=motifSwatches((clicked,action)=>{
  const candidates=colors.candidates(read());
  try{
   const delta=motifMembershipDelta(clicked.id,action,candidates);
   if(delta){write(candidates.filter(candidate=>delta[candidate.id]??candidate.enabled).map(candidate=>candidate.id));refresh();}
  }catch(error){colors.feedback(error instanceof Error?error.message:String(error));}
 });
 function refresh(){
  const ids=read(),candidates=colors.candidates(ids);
  row.hidden=!candidates.length;reset.hidden=ids===undefined;
  swatches.render(candidates);
 }
 reset.onclick=()=>{write(undefined);refresh();};
 row.append(label,swatches.root,reset);host.append(row);
 refresh();
 return colors.subscribe?.(refresh);
}

function mountWand(host:HTMLElement,area:HTMLElement,image:HTMLImageElement,selection:Selection,commit:(selection:Selection)=>void){
 const {rect,polygon,mask}=selection;
 const ratio=Math.min(1,MOTIF_MASK_EDGE/Math.max(image.naturalWidth,image.naturalHeight));
 const width=Math.max(1,Math.round(image.naturalWidth*ratio)),height=Math.max(1,Math.round(image.naturalHeight*ratio));
 const overlay=document.createElement('canvas');
 overlay.width=width;overlay.height=height;overlay.className='motif-wand-selection';
 const ctx=overlay.getContext('2d');
 if(!ctx)throw Error('Magic wand needs canvas access.');
 ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0,width,height);
 const pixels=ctx.getImageData(0,0,width,height).data,preview=ctx.createImageData(width,height);
 const scope=rasterMotifSelection(width,height,rect,polygon);
 let selected:Uint8Array|undefined=mask?rasterMotifSelection(width,height,rect,polygon,mask):undefined;
 let changed=false;
 image.alt='Click a color to select it in this region';
 const controls=document.createElement('div'),toleranceLabel=document.createElement('label'),tolerance=document.createElement('input'),value=document.createElement('output');
 tolerance.type='range';tolerance.min='0';tolerance.max='100';tolerance.value='12';value.value=tolerance.value;
 tolerance.setAttribute('aria-label','Tolerance');
 tolerance.oninput=()=>{value.value=tolerance.value;};
 toleranceLabel.append('Tolerance',tolerance,value);
 const contiguousLabel=document.createElement('label'),contiguous=document.createElement('input');
 contiguous.type='checkbox';contiguous.checked=true;contiguousLabel.append(contiguous,'Contiguous');
 controls.className='motif-wand-controls';controls.append(toleranceLabel,contiguousLabel);
 const clear=document.createElement('button'),apply=document.createElement('button');
 clear.type=apply.type='button';clear.textContent='Clear wand';apply.textContent='Apply wand';
 function render(){
  for(let i=0;i<scope.length;i++){
   const at=i*4,marked=!!selected?.[i];
   preview.data[at]=marked?70:0;preview.data[at+1]=marked?220:0;preview.data[at+2]=marked?255:0;
   preview.data[at+3]=scope[i]?(marked?120:0):156;
  }
  ctx?.putImageData(preview,0,0);
  clear.disabled=!selected;apply.disabled=!changed;
 }
 area.onclick=event=>{
  if(event.button!==0)return;
  const {x,y}=imagePoint(area,event);
  const seed=Math.min(height-1,Math.floor(y*height))*width+Math.min(width-1,Math.floor(x*width));
  const next=selectMotifWand(pixels,width,height,scope,seed,tolerance.valueAsNumber,contiguous.checked,event.altKey?'subtract':event.shiftKey?'add':'replace',selected);
  changed ||= next!==selected;selected=next;
  render();
 };
 clear.onclick=()=>{selected=undefined;changed=true;render();};
 apply.onclick=()=>commit({rect,polygon,mask:selected?{width,height,bits:encodeMotifBits(selected.length,i=>!!selected?.[i])}:undefined});
 area.append(image,overlay);host.append(controls,area,clear,apply);
 render();
}
