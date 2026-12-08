import {v3EdgeContrastIndex,v3EdgeContrastStrength} from '../properties/uiEdgeContrast.ts';
import {v4GlowWeights} from '../properties/uiEmissionV4.ts';
import {activeUiEmission,activeV3Glow,V3_GLOW_MAX_SPREAD,v3TextEffectIndex,v3EdgeThickness,v3ContrastThickness,v3NeutralEdges,v3BWThreshold,v3NeutralThreshold,v3NearTextRadius,v3ActiveSpread} from '../properties/uiEmission.ts';
import * as THREE from 'three';
import {createDocumentColorFields,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {createGlyphPaintSurface,measureGlyphRun,sameGlyphMask,type GlyphRun,type MaskLayout} from '../text/documentGpuGlow.ts';
import {textSlices} from '../text/textSlices.ts';
import {emboldenStrokeEm,emboldenStrokeOpacity} from '../properties/embolden.ts';
import {documentContourBoldWeight} from '../text/documentColorComposite.ts';
import {pixelContourValue} from '../properties/imagePixelContour.ts';
import {hasTextEmission,TEXT_GLOW_SPREAD,textGlowLayers} from '../properties/textGlow.ts';
import {mipmapGlowPadding} from '../scene/mipmapTextGlow.ts';
import {createSpatialPlacementIndex} from './spatialPresentation.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {ResolvedPaint} from '../properties/visual.ts';

const padding=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const v3Padding=Math.max(padding,V3_GLOW_MAX_SPREAD+2);
const pixelLimit=4_194_304;
const translation=/^matrix\(1, 0, 0, 1, -?[\d.]+, -?[\d.]+\)$/;
const hidden='data-spatial-gpu-glyph';
type Pane={
 owner:HTMLElement;elements:Set<HTMLElement>;clipped:boolean;dirty:boolean;
 surface?:ReturnType<typeof createGlyphPaintSurface>;mask?:MaskLayout;drawn:HTMLElement[];
 ratio?:number;key?:string;pad?:number;active:HTMLElement[];
};

function origin(owner:HTMLElement){
 const {left,top}=owner.getBoundingClientRect();
 return {x:left+owner.clientLeft,y:top+owner.clientTop};
}

/** UI glyphs share the document paint pipeline, with one native presentation per paint/scroll owner. */
export function createSpatialUiGlyphs(schedule:()=>void){
 const panes=new Map<HTMLElement,Pane>(),pending=new Set<Pane>();
 const placement=createSpatialPlacementIndex();
 const reasons=new WeakMap<HTMLElement,string>();
 const membership=new WeakMap<HTMLElement,Pane>();
 const sizes=new ResizeObserver(records=>{
  for(const {target} of records){const pane=panes.get(target as HTMLElement);if(pane)enqueue(pane,true);}
 });
 let measurements=0,rasters=0,frames=0,visits=0,copies=0;
 const fieldHost=document.createElement('span'),ink=new THREE.Color();
 let fields:ReturnType<typeof createDocumentColorFields>|undefined;
 let palette:TextPalette|undefined,failed=false,revision=0;
 let field:ReturnType<NonNullable<typeof fields>['update']>;
 let spreadKey=-1,fieldDirty=true;

 function show(pane:Pane,elements:HTMLElement[]){
  if(pane.active!==elements){
   const next=new Set(elements);
   for(const element of pane.active)if(!next.has(element))element.removeAttribute(hidden);
   for(const element of elements)element.setAttribute(hidden,'');
   pane.active=elements;
  }
  if(pane.surface)pane.surface.output.hidden=!elements.length;
 }
 function remove(pane:Pane){
  show(pane,[]);
  sizes.unobserve(pane.owner);pane.surface?.dispose();panes.delete(pane.owner);placement.remove(pane.owner);pending.delete(pane);
  for(const element of pane.elements)membership.delete(element);
 }
 function fail(){
  failed=true;
  for(const pane of panes.values())remove(pane);
  fields?.dispose();fields=undefined;
  useDocumentWallpaper(fieldHost);
 }
 function changed(){fieldDirty=true;if(fields&&panes.size)schedule();}
 function enqueue(pane:Pane,geometry=false){pane.dirty||=geometry;pending.add(pane);schedule();}
 function repositionWithin(target:Element){
  for(const owner of placement.within(target))enqueue(panes.get(owner)!);
 }
 function updateField(glowSpread:number){
  fieldDirty=false;spreadKey=glowSpread;
  const previous=field;
  field=fields?.update(glowSpread);
  if(field?.rebuilt||field?.base[2]!==previous?.base[2]||field?.baseGlow!==previous?.baseGlow||
   field?.width!==previous?.width||field?.height!==previous?.height){
   revision++;
   for(const pane of panes.values())pending.add(pane);
  }
 }

 function withdraw(element:HTMLElement){
  const pane=membership.get(element);
  if(!pane)return;
  membership.delete(element);pane.elements.delete(element);
  if(pane.active.includes(element)){
   pane.active=pane.active.filter(child=>child!==element);pane.key=undefined;
  }
  element.removeAttribute(hidden);
  if(!pane.elements.size)remove(pane);
  else enqueue(pane,true);
 }
 function enroll(element:HTMLElement,geometry:boolean){
  const current=membership.get(element);
  if(current&&!geometry)return;
  let owner=document.body,clipped=false;
  for(let p:HTMLElement|null=element;p&&p!==document.body;p=p.parentElement){
   const style=getComputedStyle(p);
   const clips=style.overflowX!=='visible'||style.overflowY!=='visible';
   const layer=style.position==='fixed'||style.position==='sticky'||style.zIndex!=='auto'||style.opacity!=='1'||style.isolation==='isolate'||
    style.transform!=='none'||style.filter!=='none'||style.backdropFilter!=='none';
   if(style.visibility!=='visible'||style.transform!=='none'&&!translation.test(style.transform)||
    style.rotate!=='none'||style.scale!=='none'||style.clipPath!=='none'||style.maskImage!=='none'||
    (clips||layer)&&style.position==='static'&&style.transform==='none'&&style.filter==='none'&&style.backdropFilter==='none'){
    withdraw(element);
    reasons.set(element,'A transform, clip or static scroll owner prevents a native glyph presentation.');
    return;
   }
   if(clips||layer){owner=p;clipped=clips;break;}
  }
  placement.track(owner);
  if(current?.owner===owner){current.clipped=clipped;enqueue(current,true);return;}
  withdraw(element);
  let pane=panes.get(owner);
  if(!pane){
   pane={owner,clipped,elements:new Set(),dirty:true,drawn:[],active:[]};
   panes.set(owner,pane);sizes.observe(owner);
  }
  membership.set(element,pane);pane.elements.add(element);enqueue(pane,true);
 }
 function measure(pane:Pane,x:number,y:number,embolden:number,pad:number){
  pane.pad=pad;
  measurements++;
  const runs:GlyphRun[]=[];
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const ordered=[...pane.elements].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
  for(const element of ordered){
   reasons.delete(element);
   const style=getComputedStyle(element),parts:GlyphRun[]=[];
   if(style.visibility!=='visible'||style.display==='none')continue;
   for(const {text,rect} of textSlices(element,true)){
    if(!text.trim()||!rect.width||!rect.height)continue;
    const glyph=measureGlyphRun(element,text.trim(),rect,style,x,y,parts.length===0);
    if(!glyph){parts.length=0;reasons.set(element,'Text shaping or transformation cannot be reconstructed by Canvas2D.');break;}
    if(!glyph.stroke&&embolden>0){
     glyph.stroke=emboldenStrokeEm(embolden)*parseFloat(style.fontSize);
     glyph.strokeOpacity=emboldenStrokeOpacity(embolden);
     glyph.contourBoldWeight=documentContourBoldWeight(Number(style.fontWeight),glyph.strokeOpacity);
    }
    parts.push(glyph);
   }
   if(!parts.length&&!reasons.has(element))reasons.set(element,'There is no measurable on-page glyph coverage.');
   for(const glyph of parts){
    left=Math.min(left,glyph.x);top=Math.min(top,glyph.y);
    right=Math.max(right,glyph.x+glyph.width);bottom=Math.max(bottom,glyph.y+glyph.height);
    runs.push(glyph);
   }
  }
  pane.dirty=false;
  if(!runs.length){pane.mask=undefined;pane.ratio=undefined;return;}
  left=Math.floor(left)-pad;top=Math.floor(top)-pad;
  const mask={x:left,y:top,width:Math.ceil(right)+pad-left,height:Math.ceil(bottom)+pad-top,runs};
  if(!sameGlyphMask(pane.mask,mask)||pane.mask?.runs.some((run,i)=>run.element!==runs[i].element)){
   pane.mask=mask;pane.ratio=undefined;
  }
 }
 function render(paint:ResolvedPaint,autoText:boolean,autoGlow:boolean){
  if(failed||!panes.size||!pending.size&&(!fields||!fieldDirty))return;
  frames++;
  const emission=activeUiEmission(palette),v4=emission?.v4,v3=activeV3Glow(emission),pad=v3?v3Padding:padding;
  const sourceGlow=v3&&autoGlow?1:v4?.intensity??paint.glow??0;
  if(!autoText&&(!autoGlow||!sourceGlow)){
   for(const pane of pending)if(pane.active.length)show(pane,[]);
   pending.clear();fieldDirty=false;
   return;
  }
  const glow=autoGlow||hasTextEmission(paint.glowColor??paint.color??'#eeeee8')?sourceGlow:0,spread=v3?v3ActiveSpread(v3):v4?.spread??paint.glowSpread??TEXT_GLOW_SPREAD.initial;
  const width=v3?v3EdgeThickness(emission):pixelContourValue('width',palette?.pixelContourTuning);
  const backgroundKey=emission&&[emission.backgroundBrightness,emission.backgroundOffset,emission.backgroundMode,v3?emission.paleAmount:0,v3BWThreshold(emission),v3NeutralEdges(emission),v3?emission.textEffect:undefined,v3?emission.edgeContrast:undefined,v3?v3EdgeContrastStrength(emission):0,v3?v3ContrastThickness(emission):0,v3?v3NearTextRadius(emission):0];
  const fieldSpread=!v3&&autoGlow&&glow>0?spread:0;
  try{
   if(fields&&(fieldDirty||spreadKey!==fieldSpread))updateField(fieldSpread);
   // A first surface initializes the field for the remaining queued groups.
   for(const pane of pending){
    pending.delete(pane);visits++;
    const {owner}=pane;
    if(!owner.isConnected){remove(pane);continue;}
    const {x,y}=origin(owner),scrollX=owner===document.body?0:owner.scrollLeft,scrollY=owner===document.body?0:owner.scrollTop;
    if(pane.dirty||pane.pad!==pad)measure(pane,x-scrollX,y-scrollY,paint.embolden??0,pad);
    const mask=pane.mask;
    if(!mask){show(pane,[]);continue;}
    if(!pane.surface){
     pane.surface=createGlyphPaintSurface(owner,fail,()=>{pane.key=undefined;enqueue(pane);});
     pane.surface.output.className='spatial-ui-glyph-paint';
     pane.surface.output.setAttribute('data-spatial-presentation','');
     // Keep the text overlay below positioned descendants such as sticky headers.
     if(owner!==document.body)owner.prepend(pane.surface.output);
     pane.surface.output.setAttribute('aria-hidden','true');
    }
    const {surface}=pane,{renderer,composite,output,canvas}=surface;
    if(!fields){
     fields=createDocumentColorFields(renderer,fieldHost,changed,true);
     updateField(fieldSpread);
     pending.delete(pane);
    }
    if(!field){show(pane,[]);continue;}
    const edge=Math.min(4096,renderer.capabilities.maxTextureSize);
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(pixelLimit/(mask.width*mask.height)),edge/Math.max(mask.width,mask.height));
    const left=Math.max(mask.x,pane.clipped?scrollX:Math.floor(scrollX-x));
    const top=Math.max(mask.y,pane.clipped?scrollY:Math.floor(scrollY-y));
    const right=Math.min(mask.x+mask.width,pane.clipped?scrollX+owner.clientWidth:Math.ceil(scrollX+innerWidth-x));
    const bottom=Math.min(mask.y+mask.height,pane.clipped?scrollY+owner.clientHeight:Math.ceil(scrollY+innerHeight-y));
    if(pane.ratio!==ratio){
     rasters++;
     pane.drawn=surface.rasterize(mask,ratio).map(index=>mask.runs[index].element);
     const drawn=new Set(pane.drawn);
     for(const run of mask.runs)if(run.first&&!drawn.has(run.element))
      reasons.set(run.element,'Native glyph metrics differ from the available Canvas2D coverage.');
     pane.ratio=ratio;pane.key=undefined;
    }
    if(!pane.drawn.length||right<=left||bottom<=top){show(pane,[]);continue;}
    const screenX=x-scrollX+left,screenY=y-scrollY+top;
    const key=JSON.stringify([screenX,screenY,left,top,right,bottom,revision,ratio,autoText,autoGlow,glow,spread,width,paint.fieldGlowTechnique,
     autoText?null:paint.color,autoGlow?null:paint.glowColor,backgroundKey,v3]);
    if(key===pane.key&&!output.hidden)continue;
    pane.key=key;
    output.style.left=`${left}px`;output.style.top=`${top}px`;
    output.style.width=`${right-left}px`;output.style.height=`${bottom-top}px`;
    surface.setSize(Math.max(1,Math.round((right-left)*ratio)),Math.max(1,Math.round((bottom-top)*ratio)));
    composite.surface.value.set(screenX,screenY,right-left,bottom-top);
    composite.maskBounds.value.set(mask.x-left,mask.y-top,canvas.width/ratio,canvas.height/ratio);
    composite.backdropSize.value.set(field.width,field.height);
    composite.motifBounds.value.set(0,0,field.width,field.height);
    [composite.baseFill.value,composite.baseContour.value]=field.base;
    [composite.motifFill.value,composite.motifContour.value]=field.motif??field.base;
    composite.baseGlow.value=field.baseGlow;composite.motifGlow.value=field.motifGlow;
    composite.layered.value=!!field.motif;
    composite.useUnpaledFill.value=autoText&&!field.motif;
    composite.unpaledFill.value=field.base[2];
    composite.manualFill.value=!autoText;
    composite.fixedGlow.value=!autoGlow;
    if(!autoText){
     ink.setStyle(paint.color??'#eeeee8',THREE.LinearSRGBColorSpace);
     composite.manualFillColor.value.set(ink.r,ink.g,ink.b);
    }
    if(!autoGlow){
     ink.setStyle(paint.glowColor??paint.color??'#eeeee8',THREE.LinearSRGBColorSpace);
     composite.fixedColor.value.set(ink.r,ink.g,ink.b);
    }
    composite.uiEmission.value=!!emission;
     composite.v3Pale.value=v3?emission?.paleAmount??0:0;
     composite.v3VisibleColorOnly.value=v3?v3BWThreshold(emission):0;
     composite.v3NeutralThreshold.value=v3NeutralThreshold(emission);
     composite.v3NeutralEdges.value=!!v3&&v3NeutralEdges(emission);
     composite.v3TextEffect.value=v3?v3TextEffectIndex(emission?.textEffect):0;
     composite.v3EdgeContrast.value=v3?v3EdgeContrastIndex(emission?.edgeContrast):0;
     composite.v3EdgeStrength.value=v3EdgeContrastStrength(emission);
    composite.uiV4Mode.value=v4?(v4.outputMode==='compress'?2:1):0;
    composite.uiV4Intensity.value=v4?.intensity??0;
    composite.uiBackgroundTuning.value.set(emission?.backgroundBrightness??1,emission?.backgroundOffset??0,emission?.backgroundMode==='local'?2:Number(emission?.backgroundMode==='highlights'));
     composite.v3LocalRadius.value=v3?v3NearTextRadius(emission):0;
    composite.hasContour.value=autoText&&!emission;
    const layers=textGlowLayers(glow,spread);
    composite.hasGlow.value=v3?glow>0&&(spread>0||!v3.sharp):!!layers.length;
    composite.glowAboveFill.value=!!palette?.glowAboveFill;
    if(v4)composite.glowOpacity.value.set(...v4GlowWeights(glow,spread));
    else if(layers.length)composite.glowOpacity.value.set(layers[0].opacity,layers[1].opacity,layers[2].opacity);
    surface.render({glow,spread,pixelRatio:ratio},paint.fieldGlowTechnique,width,v3,field.baseRevision,v3ContrastThickness(emission));
    copies++;show(pane,pane.drawn);
   }
  }catch{fail();}
 }
 return {enroll,withdraw,render,
  invalidateNear(element:HTMLElement){
   for(let p:HTMLElement|null=element;p;p=p.parentElement){
    const pane=panes.get(p);
    if(pane){enqueue(pane,true);break;}
   }
   repositionWithin(element);
  },
  repositionWithin,
  invalidatePaint(){for(const pane of panes.values())enqueue(pane);},
  get metrics(){return {measurements,rasters,frames,visits,copies};},
  glowApplied(element:Element){return membership.get(element as HTMLElement)?.surface?.composite.hasGlow.value??false;},
  reason(element:HTMLElement){return failed?'The shared GPU glyph renderer failed.':reasons.get(element);},
  update(value:TextPalette|undefined){
   if(palette===value)return;
   const old=activeUiEmission(palette),next=activeUiEmission(value);
   if(JSON.stringify(activeV3Glow(old))!==JSON.stringify(activeV3Glow(next))||v3NeutralEdges(old)!==v3NeutralEdges(next)||v3BWThreshold(old)!==v3BWThreshold(next)||old?.backgroundBrightness!==next?.backgroundBrightness||old?.backgroundOffset!==next?.backgroundOffset||old?.backgroundMode!==next?.backgroundMode||old?.textEffect!==next?.textEffect||v3EdgeThickness(old)!==v3EdgeThickness(next)||v3ContrastThickness(old)!==v3ContrastThickness(next)||v3NearTextRadius(old)!==v3NearTextRadius(next)||v3EdgeContrastIndex(old?.edgeContrast)!==v3EdgeContrastIndex(next?.edgeContrast)||v3EdgeContrastStrength(old)!==v3EdgeContrastStrength(next))
    for(const pane of panes.values())pending.add(pane);
   palette=value;
   useDocumentWallpaper(fieldHost,value);
   changed();
  },
  invalidate(fontLoaded=false){
   for(const pane of panes.values()){
    enqueue(pane,true);
    if(fontLoaded)pane.ratio=undefined;
   }
  },
  clear(){
   for(const pane of panes.values())remove(pane);
   fields?.dispose();fields=undefined;field=undefined;spreadKey=-1;
   if(palette){palette=undefined;useDocumentWallpaper(fieldHost);}
  },
 };
}
