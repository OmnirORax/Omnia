import './spatialGpuChrome.css';
import * as THREE from 'three';
import {createDocumentColorFields,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {createSpatialGeometryBatch,type BoxCoverage,type DisplayInk,type GeometryPaint} from '../text/spatialGeometryBatch.ts';
import {hasTextEmission,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {nativeAppearance} from '../composer/runtime/historyBridge.ts';
import {spatialChromePaintChannels} from './spatialChromePaint.ts';
import {createWindowPaintSurface,packWindowPaint} from './spatialPresentation.ts';
import {ruleAuto,type AutoColorRule} from '../scene/autoColors.ts';

type LocalBox=GeometryPaint&{button?:HTMLButtonElement;channel:'background'|'border'|'button'};
type ColorSource={rule?:AutoColorRule;palette?:TextPalette};
type Entry={
 root:HTMLElement;header:HTMLElement;controls:HTMLButtonElement[];paint:()=>ResolvedPaint;
 presentation:ReturnType<typeof createWindowPaintSurface>;rect?:DOMRect;local:LocalBox[];dirty:boolean;position:boolean;supported:boolean;
 hovered?:HTMLButtonElement;hoverAlpha:number;
};
const clear:DisplayInk=[0,0,0,0];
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
function spatialPalette(p?:TextPalette){
 if(!p||p.debugPattern)return;
 return p.centerImagePixels||p.pixelMotifs?{...p,centerImagePixels:false,pixelMotifs:undefined,scale:1}:p;
}
let shared:ReturnType<typeof createLayer>|undefined;
function createLayer(readSource:()=>ColorSource){
 const renderer=new THREE.WebGLRenderer({alpha:true,antialias:false,premultipliedAlpha:true,depth:false,stencil:false});
 renderer.autoClear=false;
 renderer.debug.onShaderError=()=>{throw Error('Spatial geometry shader failed');};
 const canvas=renderer.domElement;

 const fieldHost=document.createElement('span'),batch=createSpatialGeometryBatch(renderer);
 const entries=new Map<Element,Entry>();
 let field:ReturnType<ReturnType<typeof createDocumentColorFields>['update']>;
 let frame=0,fieldDirty=true,fieldKey='',closed=false,failed=false;
 let width=0,height=0,measurements=0,geometryDirty=true;
 let geometryShapes:BoxCoverage[]=[];
 let layout:ReturnType<typeof packWindowPaint>,layoutKey='';
 let presentationMs=0;
 const metrics={get draws(){return batch.metrics.draws;},get bakes(){return batch.metrics.bakes;},get measurements(){return measurements;},get presentationMs(){return presentationMs;}};
 const colors=createDocumentColorFields(renderer,fieldHost,()=>{fieldDirty=true;schedule();});
 function schedule(){if(!frame&&!closed&&!failed)frame=requestAnimationFrame(render);}
 function native(entry:Entry,active:boolean){
  entry.presentation.canvas.hidden=!active;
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
   }
  }
  schedule();
 });
 function onViewport(){
  for(const entry of entries.values())update(entry);
 }
 const unsubscribe=nativeAppearance.subscribe(onViewport);
 window.addEventListener('resize',onViewport);
 function measure(entry:Entry){
  measurements++;geometryDirty=true;entry.dirty=false;entry.local=[];entry.supported=false;
  const r=entry.rect!;
  if(!entry.root.isConnected||entry.root.hidden||entry.root.hasAttribute('data-spatial-exclude')||entry.root.scrollTop||entry.root.scrollLeft)return;
  const style=getComputedStyle(entry.root);
  if(style.transform!=='none'||style.translate!=='none'||style.rotate!=='none'||style.scale!=='none')return;
  const surface=shape(r,style),background=parseInk(style.backgroundColor);
  const headerStyle=getComputedStyle(entry.header),headerBackground=parseInk(headerStyle.backgroundColor);
  const header=entry.header.getBoundingClientRect();
  if(!surface||!background||!headerBackground||style.backgroundImage!=='none'||headerStyle.backgroundImage!=='none')return;
  const border=surface.border,windowShape=surface;
  const [windowChannels,buttonChannels,backgroundChannels]=spatialChromePaintChannels();
  const paint=entry.paint(),fixedGlow=paint.glowColor||'';
  const glowInk=fixedGlow?(hasTextEmission(fixedGlow)?parseInk(fixedGlow):clear):undefined;
  const glow=(paint.glow??0)>0;
  const backgroundInk=parseInk(backgroundChannels.color);
  const surfaceInk:DisplayInk=backgroundInk?[backgroundInk[0],backgroundInk[1],backgroundInk[2],background[3]]:background;
  entry.local.push({shape:windowShape,x:0,y:0,ink:surfaceInk,channel:'background',alpha:backgroundChannels.alpha,brightness:backgroundChannels.brightness});
  const headerShape:BoxCoverage={
   width:quantize(header.width),height:quantize(header.height),border:0,
   radii:[Math.max(0,surface.radii[0]-border),Math.max(0,surface.radii[1]-border),0,0],
  };
  entry.local.push({shape:headerShape,x:header.x-r.x,y:header.y-r.y,ink:headerBackground,channel:'background',alpha:1,brightness:1});
  entry.local.push({shape:surface,x:0,y:0,ink:parseInk(windowChannels.color)??parseInk(style.borderTopColor),channel:'border',alpha:windowChannels.alpha,brightness:windowChannels.brightness,ring:true,glow,glowInk});
  for(const button of entry.controls){
   if(button.hasAttribute('data-spatial-exclude'))continue;
   const box=button.getBoundingClientRect(),buttonStyle=getComputedStyle(button),buttonShape=shape(box,buttonStyle);
   if(!buttonShape||buttonShape.border||buttonStyle.backgroundImage!=='none')return;
   const opacity=Number(buttonStyle.opacity);
   entry.local.push({
    shape:buttonShape,x:box.x-r.x,y:box.y-r.y,ink:parseInk(buttonChannels.color)??[1,1,1,1],channel:'button',
    alpha:buttonChannels.alpha*opacity,brightness:buttonChannels.brightness,glow,glowInk,button,
   });
  }
  entry.supported=true;
 }
 function render(){
  frame=0;
  try{
   const first=entries.values().next().value as Entry|undefined;
   if(!first)return;
   const paint=first.paint(),{rule,palette:stored}=readSource(),palette=spatialPalette(stored);
   const nextKey=JSON.stringify(palette)??'';
   if(nextKey!==fieldKey){
    fieldKey=nextKey;fieldDirty=true;useDocumentWallpaper(fieldHost,palette);
   }
   if(fieldDirty){fieldDirty=false;field=colors.update(0);}
   const w=innerWidth,h=innerHeight;
   const spread=(paint.glow??0)>0?paint.glowSpread??TEXT_GLOW_SPREAD.initial:0;
   const pad=spread>0?Math.ceil(spread*2.4)+2:2;
   const auto=(channel:Parameters<typeof ruleAuto>[1])=>!!field&&ruleAuto(rule,channel);
   const canPaint=!!field&&!!rule?.enabled;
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
   const active=all.filter(entry=>canPaint&&entry.supported);
   const sizes=active.map(({rect:r})=>({width:Math.ceil(r!.width)+2*pad,height:Math.ceil(r!.height)+2*pad}));
   const signature=sizes.map(s=>`${s.width}:${s.height}`).join(',');
   if(signature!==layoutKey||!layout){
    layoutKey=signature;
    layout=packWindowPaint(sizes,Math.min(4096,renderer.capabilities.maxTextureSize));
   }
   if(!layout||layout.width*layout.height>4_194_304){
    for(const entry of all)native(entry,false);
    return;
   }
   if(width!==layout.width||height!==layout.height){
    width=layout.width;height=layout.height;renderer.setSize(width,height,false);
   }
   const visible=new Set(active);
   for(const [index,entry] of active.entries()){
    const r=entry.rect!,tile=layout.tiles[index];
    const offset=[tile.x+pad-r.left,tile.y+pad-r.top] as const;
    const tileClip=[r.left-pad,r.top-pad,r.left-pad+tile.width,r.top-pad+tile.height] as const;
    for(const local of entry.local){
     const alpha=local.button?local.alpha*(local.button===entry.hovered?entry.hoverAlpha:0)
      :local.channel==='background'&&auto('background')?local.alpha*(local.ink?.[3]??1):local.alpha;
     const clip=local.button?[r.left,r.top,r.right,r.bottom] as const:tileClip;
     paints.push({...local,x:r.left+local.x,y:r.top+local.y,alpha,clip,offset,
      ink:auto(local.channel)?undefined:local.ink,glowInk:auto('textGlow')?undefined:local.glowInk});
    }
   }
   batch.setField(field?.base[0],field?.base[2],field?.width??w,field?.height??h);
   const accepted=batch.setGeometry(paints,spread,paint.glow??0,geometryShapes);
   if(accepted&&active.length){
    batch.render(width,height);
    const start=performance.now();
    for(const [index,entry] of active.entries()){
     const r=entry.rect!;
     entry.presentation.present(canvas,layout.tiles[index],r.left-pad,r.top-pad);
    }
    presentationMs+=performance.now()-start;
   }
   for(const entry of all)native(entry,accepted&&visible.has(entry));
  }catch{fail();}
 }
 return {
  metrics,
  add(root:HTMLElement,header:HTMLElement,controls:HTMLButtonElement[],paint:()=>ResolvedPaint){
   const entry:Entry={root,header,controls,paint,presentation:createWindowPaintSurface(root),local:[],dirty:true,position:true,supported:false,hoverAlpha:0};
   entries.set(root,entry);
   changes.observe(root,{attributes:true,attributeFilter:['style','class','hidden','data-spatial-exclude']});
   for(const button of controls)changes.observe(button,{attributes:true,attributeFilter:['data-spatial-exclude','disabled']});for(const element of [root,header,...controls])sizes.observe(element);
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
    entry.presentation.canvas.remove();
    changes.disconnect();
    for(const other of entries.values()){
     changes.observe(other.root,{attributes:true,attributeFilter:['style','class','hidden','data-spatial-exclude']});
     for(const button of other.controls)changes.observe(button,{attributes:true,attributeFilter:['data-spatial-exclude','disabled']});
    }
    if(entries.size){schedule();return;}
    closed=true;cancelAnimationFrame(frame);sizes.disconnect();changes.disconnect();unsubscribe();
    window.removeEventListener('resize',onViewport);canvas.removeEventListener('webglcontextlost',fail);
    colors.dispose();useDocumentWallpaper(fieldHost);batch.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove();
    shared=undefined;
   }};
  },
 };
}

export function spatialGpuChrome(root:HTMLElement,paint:()=>ResolvedPaint,source:()=>ColorSource){
 const header=root.querySelector<HTMLElement>(':scope > header');
 if(!header)return;
 try{
  shared??=createLayer(source);
  return shared.add(root,header,[...header.querySelectorAll('button')],paint);
 }catch{return;}
}
