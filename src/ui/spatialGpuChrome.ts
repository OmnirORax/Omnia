import './spatialGpuChrome.css';
import * as THREE from 'three';
import {createDocumentColorFields,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {createSpatialGeometryBatch,type BoxCoverage,type DisplayInk,type GeometryPaint} from '../text/spatialGeometryBatch.ts';
import {hasTextEmission,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {nativeAppearance} from '../composer/runtime/historyBridge.ts';
import {colorOption,spatialChromePaintChannels} from './spatialChromePaint.ts';
import {budgetPixelRatio,RENDER_BUDGET} from '../renderBudget.ts';

type LocalBox=GeometryPaint&{button?:HTMLButtonElement};
type Entry={
 root:HTMLElement;header:HTMLElement;controls:HTMLButtonElement[];paint:()=>ResolvedPaint;
 rect?:DOMRect;local:LocalBox[];dirty:boolean;position:boolean;supported:boolean;
 hovered?:HTMLButtonElement;hoverAlpha:number;
};
const clear:DisplayInk=[0,0,0,0];
const obstacles='.panel,#tools,.context-actions,.floating-window,.function-frame';
const px=(v:string)=>/^\d+(?:\.\d+)?px$/.test(v)?parseFloat(v):NaN;
const quantize=(n:number)=>Math.round(n*64)/64;
function parseInk(value:string):DisplayInk|undefined{
 if(/^#[\da-f]{6}$/i.test(value))return [...(value.slice(1).match(/../g)!.map(v=>parseInt(v,16)/255) as [number,number,number]),1];
 if(value==='transparent')return clear;
 const match=value.match(/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)$/);
 return match?[Number(match[1])/255,Number(match[2])/255,Number(match[3])/255,Number(match[4]??1)]:undefined;
}
function shape(rect:DOMRect,style:CSSStyleDeclaration):BoxCoverage|undefined{
 const radii=[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius].map(px);
 const borders=[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth].map(px);
 if(radii.some(n=>!Number.isFinite(n))||borders.some(n=>n!==borders[0])||!(rect.width>0&&rect.height>0))return;
 return {width:quantize(rect.width),height:quantize(rect.height),radii,border:borders[0]};
}
function rectsOverlap(a:DOMRect,b:DOMRect,pad:number){
 return b.width>0&&b.height>0&&a.left-pad<b.right&&a.right+pad>b.left&&a.top-pad<b.bottom&&a.bottom+pad>b.top;
}
function spatialPalette(p?:TextPalette){
 if(!p||p.debugPattern)return;
 return p.centerImagePixels||p.pixelMotifs?{...p,centerImagePixels:false,pixelMotifs:undefined,scale:1}:p;
}
let shared:ReturnType<typeof createLayer>|undefined;
function createLayer(){
 const renderer=new THREE.WebGLRenderer({alpha:true,antialias:false,premultipliedAlpha:true,depth:false,stencil:false});
 renderer.autoClear=false;
 renderer.debug.onShaderError=()=>{throw Error('Spatial geometry shader failed');};
 const canvas=renderer.domElement;
 canvas.className='spatial-gpu-chrome-layer';canvas.setAttribute('aria-hidden','true');
 document.body.prepend(canvas);
 const fieldHost=document.createElement('span'),batch=createSpatialGeometryBatch(renderer);
 const entries=new Map<Element,Entry>(),external=new Map<Element,DOMRect>();
 const options=new URLSearchParams(location.search);
 const borderManual=parseInk(colorOption(options,'spatial-border-manual'));
 const buttonManual=parseInk(colorOption(options,'spatial-button-manual'));
 const glowManual=colorOption(options,'spatial-glow-manual');
 let field:ReturnType<ReturnType<typeof createDocumentColorFields>['update']>;
 let frame=0,fieldDirty=true,fieldKey='',closed=false,failed=false,externalDirty=true;
 let width=0,height=0,measurements=0,geometryDirty=true;
 let geometryShapes:BoxCoverage[]=[];
 const metrics={get draws(){return batch.metrics.draws;},get bakes(){return batch.metrics.bakes;},get measurements(){return measurements;}};
 const colors=createDocumentColorFields(renderer,fieldHost,()=>{fieldDirty=true;schedule();});
 function schedule(){if(!frame&&!closed&&!failed)frame=requestAnimationFrame(render);}
 function native(entry:Entry,active:boolean){
  entry.root.toggleAttribute('data-spatial-gpu-paint',active);
  entry.root.toggleAttribute('data-spatial-glow-replaced',active);
  for(const button of entry.controls)button.toggleAttribute('data-spatial-glow-replaced',active&&!button.hasAttribute('data-spatial-exclude'));
 }
 function fail(){failed=true;canvas.hidden=true;for(const entry of entries.values())native(entry,false);}
 canvas.addEventListener('webglcontextlost',fail);
 function update(entry:Entry){
  entry.dirty=true;entry.position=true;schedule();
 }
 const sizes=new ResizeObserver(records=>{
  for(const {target} of records){
   const entry=entries.get(target)??entries.get(target.closest('.node-search-panel')!);
   if(entry)update(entry);
  }
 });
 const changes=new MutationObserver(records=>{
  for(const {target,attributeName} of records){
   const element=target as Element;
   const entry=entries.get(element);
   if(entry){
    entry.position=true;
    if(attributeName!=='style')entry.dirty=true;
   }else if(element.hasAttribute('data-spatial-gpu-control')){
    const owner=entries.get(element.closest('.node-search-panel')!);
    if(owner)owner.dirty=true;
   }else externalDirty=true;
  }
  schedule();
 });
 function setObstacles(){
  external.clear();changes.disconnect();
  changes.observe(document.body,{childList:true});
  for(const root of document.querySelectorAll(obstacles)){
   if(!entries.has(root))external.set(root,root.getBoundingClientRect());
   changes.observe(root,{attributes:true,attributeFilter:['style','class','hidden','data-spatial-exclude']});
  }
  for(const entry of entries.values())for(const button of entry.controls)changes.observe(button,{attributes:true,attributeFilter:['data-spatial-exclude','disabled']});
  externalDirty=false;
 }
 function onViewport(){
  externalDirty=true;for(const entry of entries.values())update(entry);schedule();
 }
 const unsubscribe=nativeAppearance.subscribe(onViewport);
 window.addEventListener('resize',onViewport);
 function measure(entry:Entry){
  measurements++;geometryDirty=true;entry.dirty=false;entry.local=[];entry.supported=false;
  const r=entry.rect!;
  if(!entry.root.isConnected||entry.root.hidden||entry.root.hasAttribute('data-spatial-exclude')||entry.root.scrollTop)return;
  const style=getComputedStyle(entry.root);
  const surface=shape(r,style),background=parseInk(style.backgroundColor);
  const headerStyle=getComputedStyle(entry.header),headerBackground=parseInk(headerStyle.backgroundColor);
  const header=entry.header.getBoundingClientRect();
  if(!surface||!background||!headerBackground||style.backgroundImage!=='none'||headerStyle.backgroundImage!=='none')return;
  const border=surface.border,windowShape=surface;
  const [windowChannels,buttonChannels]=spatialChromePaintChannels();
  const paint=entry.paint(),fixedGlow=glowManual||(paint.fixedGlow?paint.glowColor:'')||'';
  const glowInk=fixedGlow?(hasTextEmission(fixedGlow)?parseInk(fixedGlow):clear):undefined;
  const glow=(paint.glow??0)>0;
  entry.local.push({shape:windowShape,x:0,y:0,ink:background,alpha:1,brightness:1});
  const headerShape:BoxCoverage={
   width:quantize(header.width),height:quantize(header.height),border:0,
   radii:[Math.max(0,surface.radii[0]-border),Math.max(0,surface.radii[1]-border),0,0],
  };
  entry.local.push({shape:headerShape,x:header.x-r.x,y:header.y-r.y,ink:headerBackground,alpha:1,brightness:1});
  entry.local.push({shape:surface,x:0,y:0,ink:borderManual,alpha:windowChannels.alpha,brightness:windowChannels.brightness,ring:true,glow,glowInk});
  for(const button of entry.controls){
   if(button.hasAttribute('data-spatial-exclude'))continue;
   const box=button.getBoundingClientRect(),buttonStyle=getComputedStyle(button),buttonShape=shape(box,buttonStyle);
   if(!buttonShape||buttonShape.border||buttonStyle.backgroundImage!=='none')return;
   const opacity=Number(buttonStyle.opacity);
   entry.local.push({
    shape:buttonShape,x:box.x-r.x,y:box.y-r.y,ink:buttonManual,
    alpha:buttonChannels.alpha*opacity,brightness:buttonChannels.brightness,glow,glowInk,button,
   });
  }
  entry.supported=true;
 }
 function render(){
  frame=0;
  try{
   if(externalDirty)setObstacles();
   const first=entries.values().next().value as Entry|undefined;
   if(!first)return;
   const paint=first.paint(),palette=spatialPalette(paint.palette);
   const nextKey=JSON.stringify(palette)??'';
   if(nextKey!==fieldKey){
    fieldKey=nextKey;fieldDirty=true;useDocumentWallpaper(fieldHost,palette);
   }
   if(fieldDirty){fieldDirty=false;field=colors.update(0);}
   const w=innerWidth,h=innerHeight;
   if(width!==w||height!==h){
    width=w;height=h;
    renderer.setPixelRatio(budgetPixelRatio(w,h,1,RENDER_BUDGET.overlayPixels,1));
    renderer.setSize(w,h,false);
   }
   const spread=(paint.glow??0)>0?paint.glowSpread??TEXT_GLOW_SPREAD.initial:0;
   const pad=spread>0?Math.ceil(spread*2.4)+2:2;
   const automaticGlow=(paint.glow??0)>0&&spread>0&&!glowManual&&!paint.fixedGlow;
   const canPaint=!!field||!!(borderManual&&buttonManual&&!automaticGlow);
   const all=[...entries.values()];
   for(const entry of all){
    if(entry.position||!entry.rect){
     const r=entry.root.getBoundingClientRect();
     if(!entry.rect||r.width!==entry.rect.width||r.height!==entry.rect.height)entry.dirty=true;
     entry.rect=r;entry.position=false;
    }
    if(entry.dirty)native(entry,false);
   }
   for(const entry of all)if(entry.dirty)measure(entry);
   if(geometryDirty){geometryShapes=all.flatMap(e=>e.local.map(p=>p.shape));geometryDirty=false;}
   const paints:GeometryPaint[]=[];
   const externalRects=[...external];
   const active=new Set<Entry>();
   for(const entry of all){
    const r=entry.rect!;
    // This layer sits below the native window stack. Preserve the ordinary
    // stack in intersections that would interleave GPU paint and DOM content.
    if(!canPaint||!entry.supported)continue;
    const overlap=all.some(other=>other!==entry&&rectsOverlap(r,other.rect!,pad))||
     externalRects.some(([element,box])=>!entry.root.contains(element)&&rectsOverlap(r,box,pad));
    if(overlap)continue;
    active.add(entry);
    for(const local of entry.local){
     const alpha=local.button?local.alpha*(local.button===entry.hovered?entry.hoverAlpha:0):local.alpha;
     const clip=local.button?[r.left,r.top,r.right,r.bottom] as const:undefined;
     paints.push({...local,x:r.left+local.x,y:r.top+local.y,alpha,clip});
    }
   }
   batch.setField(field?.base[0],field?.base[2],field?.width??w,field?.height??h);
   const accepted=batch.setGeometry(paints,spread,paint.glow??0,geometryShapes);
   batch.render(w,h);
   for(const entry of all)native(entry,accepted&&active.has(entry));
  }catch{fail();}
 }
 return {
  metrics,
  add(root:HTMLElement,header:HTMLElement,controls:HTMLButtonElement[],paint:()=>ResolvedPaint){
   const entry:Entry={root,header,controls,paint,local:[],dirty:true,position:true,supported:false,hoverAlpha:0};
   entries.set(root,entry);externalDirty=true;for(const element of [root,header,...controls])sizes.observe(element);
   for(const button of controls)button.dataset.spatialGpuControl='';
   const hover=(event:PointerEvent)=>{
    const target=event.type==='pointerout'?event.relatedTarget:event.target;
    const button=target instanceof Element?target.closest('button'):null;
    const next=controls.find(control=>control===button);
    if(next===entry.hovered)return;
    entry.hovered=next;
    const opacity=next?getComputedStyle(next).getPropertyValue('--button-hover-opacity'):'';
    const match=opacity.match(/calc\(\s*([\d.]+)\s*\/\s*([\d.]+)\s*\*\s*100%\s*\)/);
    entry.hoverAlpha=match?Number(match[1])/Number(match[2]):(parseFloat(opacity)||0)/100;
    schedule();
   };
   const scroll=()=>update(entry);
   root.addEventListener('pointerover',hover);root.addEventListener('pointerout',hover);
   root.addEventListener('scroll',scroll);
   schedule();
   return {metrics,update:()=>update(entry),stop(){
    root.removeEventListener('pointerover',hover);root.removeEventListener('pointerout',hover);
    root.removeEventListener('scroll',scroll);
    for(const element of [root,header,...controls])sizes.unobserve(element);
    for(const button of controls)delete button.dataset.spatialGpuControl;
    native(entry,false);entries.delete(root);geometryDirty=true;
    externalDirty=true;
    if(entries.size){schedule();return;}
    closed=true;cancelAnimationFrame(frame);sizes.disconnect();changes.disconnect();unsubscribe();
    window.removeEventListener('resize',onViewport);canvas.removeEventListener('webglcontextlost',fail);
    colors.dispose();useDocumentWallpaper(fieldHost);batch.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();
    shared=undefined;
   }};
  },
 };
}

export function spatialGpuChrome(root:HTMLElement,paint:()=>ResolvedPaint){
 const header=root.querySelector<HTMLElement>(':scope > header');
 if(!header)return;
 try{
  shared??=createLayer();
  return shared.add(root,header,[...header.querySelectorAll('button')],paint);
 }catch{return;}
}
