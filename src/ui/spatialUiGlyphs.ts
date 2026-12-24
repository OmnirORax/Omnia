import {sameValue} from '../core/equality.ts';
import {motifMapped,effectiveMotifGlow,effectivePaintTuning,paintConsumerInputs} from '../scene/imageV2Settings.ts';
import {acEdgeContrastStrength,coreColorGaps} from '../properties/uiEdgeContrast.ts';
import {activeUiEmission,AC_GLOW_MAX_SPREAD,acEdgeThickness,acContrastThickness,acNeutralEdges,acBWThreshold,acNearTextRadius,acActiveSpread} from '../properties/uiEmission.ts';
import * as THREE from 'three';
import {createDocumentColorFields,screenSpatialPalette,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {configureACSurface,configureGlyphMaterials,configureTextEdge,createGlyphPaintSurface,measureGlyphRun,sameGlyphMask,type GlyphRun,type MaskLayout} from '../text/documentGpuGlow.ts';
import {textSlices} from '../text/textSlices.ts';
import {emboldenStrokeEm,emboldenStrokeOpacity} from '../properties/embolden.ts';
import {documentContourBoldWeight} from '../text/documentColorComposite.ts';
import {hasTextEmission,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {mipmapGlowPadding} from '../scene/mipmapTextGlow.ts';
import {createNativeSvgCoverage} from './nativeSvgCoverage.ts';
import {createSpatialPlacementIndex,clipsVisibleGlyphs,scrollGlyphWindow,type PaintTile} from './spatialPresentation.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {PaintLeaf} from '../scene/autoColorChannels.ts';
import {fontSizeScale,type ResolvedPaint} from '../properties/visual.ts';

const padding=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const acPadding=Math.max(padding,AC_GLOW_MAX_SPREAD+2);
const pixelLimit=4_194_304;
const translation=/^matrix\(1, 0, 0, 1, -?[\d.]+, -?[\d.]+\)$/;
type PaintNode=HTMLElement|SVGSVGElement;
type SvgRun={element:SVGSVGElement;bitmap:ImageBitmap;x:number;y:number;width:number;height:number};
const hidden=(element:PaintNode)=>element instanceof SVGSVGElement?'data-spatial-gpu-svg':'data-spatial-gpu-glyph';

function drawSvgRuns(canvas:HTMLCanvasElement, runs:readonly SvgRun[], mask:MaskLayout, ratio:number) {
 const ctx=canvas.getContext('2d')!;
 ctx.save();
 ctx.setTransform(ratio,0,0,ratio,0,0);
 ctx.globalCompositeOperation='lighter';
 for(const run of runs)ctx.drawImage(run.bitmap,run.x-mask.x,run.y-mask.y,run.width,run.height);
 ctx.restore();
}
type Pane={
 owner:HTMLElement;elements:Set<HTMLElement>;clipped:boolean;dirty:boolean;
 surface?:ReturnType<typeof createGlyphPaintSurface>;mask?:MaskLayout;drawn:PaintNode[];symbols?:Set<SVGSVGElement>;svgRuns?:SvgRun[];svgRouting?:number;
 ratio?:number;key?:string;pad?:number;maskWindow?:PaintTile;active:PaintNode[];
};

function origin(owner:HTMLElement){
 const {left,top}=owner.getBoundingClientRect();
 return {x:left+owner.clientLeft,y:top+owner.clientTop};
}

/** UI glyphs share the document paint pipeline, with one native presentation per paint/scroll owner. */
export function createSpatialUiGlyphs(schedule:()=>void){
 const panes=new Map<HTMLElement,Pane>(),pending=new Set<Pane>();
 const placement=createSpatialPlacementIndex();
 const svgPlacement=createSpatialPlacementIndex<SVGSVGElement>();
 const reasons=new WeakMap<PaintNode,string>();
 const membership=new WeakMap<PaintNode,Pane>();
 const svgCoverage=createNativeSvgCoverage(svg=>{
  const pane=membership.get(svg);
  if(pane)enqueue(pane,true);
 });
 const sizes=new ResizeObserver(records=>{
  for(const {target} of records){
   if(target instanceof SVGSVGElement){
    const pane=membership.get(target);
    if(pane){svgCoverage.invalidate(target);enqueue(pane,true);}
   }else{
    const pane=panes.get(target as HTMLElement);
    if(pane)enqueue(pane,true);
   }
  }
 });
 let measurements=0,rasters=0,frames=0,visits=0,copies=0;
 const fieldHost=document.createElement('span'),ink=new THREE.Color();
 let fields:ReturnType<typeof createDocumentColorFields>|undefined;
 let palette:TextPalette|undefined,patternTargets:ReadonlySet<PaintLeaf>=new Set(),failed=false,revision=0;
 let field:ReturnType<NonNullable<typeof fields>['update']>;
 let spreadKey=-1,fieldDirty=true;

 function show(pane:Pane,elements:PaintNode[]){
  if(pane.active!==elements){
   const next=new Set(elements);
   for(const element of pane.active)if(!next.has(element))element.removeAttribute(hidden(element));
   for(const element of elements)if(!element.hasAttribute(hidden(element)))element.setAttribute(hidden(element),'');
   pane.active=elements;
  }
  if(pane.surface)pane.surface.output.hidden=!elements.length;
 }
 function remove(pane:Pane){
  show(pane,[]);
  sizes.unobserve(pane.owner);pane.surface?.dispose();panes.delete(pane.owner);placement.remove(pane.owner);pending.delete(pane);
  for(const element of pane.elements)membership.delete(element);
  for(const svg of pane.symbols??[]){
   membership.delete(svg);sizes.unobserve(svg);svgCoverage.remove(svg);svgPlacement.remove(svg);
  }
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
  for(const svg of svgPlacement.within(target)){
   const pane=membership.get(svg);
   if(pane)enqueue(pane,true);
  }
  for(const owner of placement.within(target))enqueue(panes.get(owner)!);
 }
 function updateField(glowSpread:number){
  fieldDirty=false;spreadKey=glowSpread;
  const previous=field;
  field=fields?.update(glowSpread);
  if(field?.rebuilt||field?.base[0]!==previous?.base[0]||field?.base[1]!==previous?.base[1]||field?.base[2]!==previous?.base[2]||field?.baseGlow!==previous?.baseGlow||
   field?.width!==previous?.width||field?.height!==previous?.height){
   revision++;
   for(const pane of panes.values())pending.add(pane);
  }
 }

 function withdraw(element:PaintNode){
  const pane=membership.get(element);
  if(!pane)return;
  membership.delete(element);
  if(element instanceof SVGSVGElement){
   sizes.unobserve(element);svgCoverage.remove(element);svgPlacement.remove(element);
   pane.symbols?.delete(element);
  }else pane.elements.delete(element);
  if(pane.active.includes(element)){
   pane.active=pane.active.filter(child=>child!==element);pane.key=undefined;
  }
  element.removeAttribute(hidden(element));
  if(!pane.elements.size&&!pane.symbols?.size)remove(pane);
  else enqueue(pane,true);
 }
 function enroll(element:PaintNode,geometry:boolean){
  if(failed)return;
  const svg=element instanceof SVGSVGElement;
  const current=membership.get(element);
  if(current&&!geometry&&!svg)return;
  let owner=document.body,clipped=false;
  for(let p=svg?element.parentElement:element as HTMLElement;p&&p!==document.body;p=p.parentElement){
   const style=getComputedStyle(p);
   const overflow=style.overflowX!=='visible'||style.overflowY!=='visible';
   // A text-only static box with overflow configured but no clipped content
   // has no distinct glyph geometry or scroll owner to reproduce.
   const clips=overflow&&!(p===element&&style.position==='static'&&p.childElementCount===0&&
    !clipsVisibleGlyphs(style,p));
   // The axis-wheel host clips both its SVG and its own presentation in the browser.
   const wheelClip=svg&&style.clipPath==='circle(50%)'&&style.position!=='static';
   const layer=style.position==='fixed'||style.position==='sticky'||style.zIndex!=='auto'||style.opacity!=='1'||style.isolation==='isolate'||
    style.transform!=='none'||style.filter!=='none'||style.backdropFilter!=='none'||wheelClip;
   if(style.visibility!=='visible'||style.transform!=='none'&&!translation.test(style.transform)||
    style.rotate!=='none'||style.scale!=='none'||style.clipPath!=='none'&&!wheelClip||style.maskImage!=='none'||
    (clips||layer)&&style.position==='static'&&style.transform==='none'&&style.filter==='none'&&style.backdropFilter==='none'){
    withdraw(element);
    reasons.set(element,'A transform, clip or static scroll owner prevents a native glyph presentation.');
    return;
   }
   if(clips||layer){owner=p;clipped=clips;break;}
  }
  placement.track(owner);
  if(svg)reasons.delete(element);
  if(current?.owner===owner){current.clipped=clipped;if(svg){svgCoverage.invalidate(element);svgPlacement.track(element,owner);}enqueue(current,true);return;}
  withdraw(element);
  let pane=panes.get(owner);
  if(!pane){
   pane={owner,clipped,elements:new Set(),dirty:true,drawn:[],active:[]};
   panes.set(owner,pane);sizes.observe(owner);
  }
  membership.set(element,pane);
  if(svg){(pane.symbols??=new Set()).add(element);sizes.observe(element);svgPlacement.track(element,owner);}
  else pane.elements.add(element);
  enqueue(pane,true);
 }
 function measure(pane:Pane,x:number,y:number,embolden:number,pad:number,includeSvg:boolean,includeText:boolean){
  pane.pad=pad;
  measurements++;
  const runs:GlyphRun[]=[],svgs=pane.symbols?.size?[] as SvgRun[]:undefined;
  const bounds=pane.maskWindow;
  const outside=(rect:Pick<DOMRect,'left'|'top'|'width'|'height'>)=>!!bounds&&
   (rect.left-x+rect.width<bounds.x||rect.left-x>bounds.x+bounds.width||
    rect.top-y+rect.height<bounds.y||rect.top-y>bounds.y+bounds.height);
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  if(includeSvg)for(const element of pane.symbols??[]){
   const rect=element.getBoundingClientRect();
   if(outside(rect))continue;
   const bitmap=svgCoverage.read(element,rect,Math.min(devicePixelRatio||1,2));
   if(!bitmap)continue;
   const run={element,bitmap,x:rect.left-x,y:rect.top-y,width:rect.width,height:rect.height};
   left=Math.min(left,run.x);top=Math.min(top,run.y);
   right=Math.max(right,run.x+run.width);bottom=Math.max(bottom,run.y+run.height);
   svgs!.push(run);
  }
  const ordered=includeText?[...pane.elements].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1):[];
  for(const element of ordered){
   reasons.delete(element);
   // Ordinary offscreen boxes need no text-range measurements. Overflowing
   // or display:contents boxes still use their actual text fragment bounds.
   if(bounds){
    const rect=element.getBoundingClientRect();
    if(rect.width&&rect.height&&outside(rect)&&element.scrollWidth<=element.clientWidth&&element.scrollHeight<=element.clientHeight)continue;
   }
   const style=getComputedStyle(element),parts:GlyphRun[]=[];
   if(style.visibility!=='visible'||style.display==='none')continue;
   for(const {text,rect} of textSlices(element,true)){
    if(!text.trim()||!rect.width||!rect.height||outside(rect))continue;
    const glyph=measureGlyphRun(element,text,rect,style,x,y,parts.length===0);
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
  if((svgs?.length??0)!==(pane.svgRuns?.length??0)||svgs?.some((run,i)=>{
   const previous=pane.svgRuns![i];
   return run.element!==previous.element||run.bitmap!==previous.bitmap||run.x!==previous.x||run.y!==previous.y||
    run.width!==previous.width||run.height!==previous.height;
  }))pane.ratio=undefined;
  pane.svgRuns=svgs;
  if(!runs.length&&!svgs?.length){pane.mask=undefined;pane.ratio=undefined;return;}
  left=Math.floor(left)-pad;top=Math.floor(top)-pad;
  right=Math.ceil(right)+pad;bottom=Math.ceil(bottom)+pad;
  if(bounds){
   left=Math.max(left,bounds.x);top=Math.max(top,bounds.y);
   right=Math.min(right,bounds.x+bounds.width);bottom=Math.min(bottom,bounds.y+bounds.height);
  }
  if(right<=left||bottom<=top){pane.mask=undefined;pane.ratio=undefined;return;}
  const mask={x:left,y:top,width:right-left,height:bottom-top,runs};
  if(!sameGlyphMask(pane.mask,mask)||pane.mask?.runs.some((run,i)=>run.element!==runs[i].element)){
   pane.mask=mask;pane.ratio=undefined;
  }
 }
 function render(paint:ResolvedPaint,autoText:boolean,autoGlow:boolean,autoIcon=false,autoContour=false,selectedPatterns:ReadonlySet<PaintLeaf>=patternTargets){
  if(failed||!panes.size||!pending.size&&(!fields||!fieldDirty))return;
  frames++;
  const emission=activeUiEmission(palette),ac=effectiveMotifGlow(palette,'textGlow',autoGlow),pad=acPadding;
  const sourceGlow=autoGlow?1:paint.glow??0;
  if(!ac||!autoText&&!autoIcon&&!autoContour&&(!autoGlow||!sourceGlow)){
   for(const pane of pending)if(pane.active.length)show(pane,[]);
   pending.clear();fieldDirty=false;
   return;
  }
  const glow=autoGlow||hasTextEmission(paint.glowColor??paint.color??'#eeeee8')?sourceGlow:0,spread=acActiveSpread(ac);
  const width=acEdgeThickness(emission);
  const backgroundKey=emission&&[emission.backgroundBrightness,emission.backgroundOffset,emission.backgroundMode,ac?emission.paleAmount:0,acBWThreshold(emission),acNeutralEdges(emission),!!ac&&!!emission.neutralBlackOnly,!!ac&&!!emission.neutralNoGlow,!!ac&&!!emission.edgeExcludeBW,ac?emission.textEffect:undefined,ac?emission.edgeContrast:undefined,ac?acEdgeContrastStrength(emission):0,ac?coreColorGaps(emission):undefined,ac?acContrastThickness(emission):0,ac?acNearTextRadius(emission):0];
  const fieldSpread=0,textActive=autoText||autoContour||autoGlow&&!!sourceGlow;
  try{
   if(fields&&(fieldDirty||spreadKey!==fieldSpread))updateField(fieldSpread);
   // A first surface initializes the field for the remaining queued groups.
   for(const pane of pending){
    pending.delete(pane);visits++;
    const {owner}=pane;
    if(!owner.isConnected){remove(pane);continue;}
    const {x,y}=origin(owner),scrollX=owner===document.body?0:owner.scrollLeft,scrollY=owner===document.body?0:owner.scrollTop;
    const hasSymbols=!!pane.symbols?.size;
    const includeText=textActive&&!!pane.elements.size;
    // A pane has one fill mapping and glow accumulation pass. Keep incompatible paint native.
    const includeSvg=hasSymbols&&autoIcon&&(!includeText||
     autoText&&!autoContour&&patternTargets.has('text')===patternTargets.has('icon')&&motifMapped(palette,'text')===motifMapped(palette,'icon')&&sameValue(effectivePaintTuning(palette,'text'),effectivePaintTuning(palette,'icon'))&&(autoGlow||!sourceGlow));
    const svgRouting=includeSvg?includeText?2:1:0;
    if(!includeText&&!includeSvg){
     pane.svgRouting=svgRouting;
     if(pane.active.length)show(pane,[]);
     continue;
    }
    const maskWindow=pane.clipped?scrollGlyphWindow({x:scrollX,y:scrollY,width:owner.clientWidth,height:owner.clientHeight},pad,pane.maskWindow):undefined;
    if(pane.dirty||pane.pad!==pad||pane.svgRouting!==svgRouting||maskWindow!==pane.maskWindow){
     pane.maskWindow=maskWindow;
     measure(pane,x-scrollX,y-scrollY,paint.embolden??0,pad,includeSvg,includeText);
     pane.svgRouting=svgRouting;
    }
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
     fields=createDocumentColorFields(renderer,fieldHost,changed,true,true);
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
     const svgs=pane.svgRuns;
     const append=svgs?.length?(canvas:HTMLCanvasElement)=>drawSvgRuns(canvas,svgs,mask,ratio):undefined;
     if(append&&!mask.runs.length){
      surface.rasterizeCoverage(canvas=>{
       canvas.width=Math.ceil(mask.width*ratio);canvas.height=Math.ceil(mask.height*ratio);
       append(canvas);
      });
      pane.drawn=[];
     }else pane.drawn=surface.rasterize(mask,ratio,append).map(index=>mask.runs[index].element);
     if(svgs?.length)pane.drawn.push(...svgs.map(run=>run.element));
     const drawn=new Set(pane.drawn);
     for(const run of mask.runs)if(run.first&&!drawn.has(run.element))
      reasons.set(run.element,'Native glyph metrics differ from the available Canvas2D coverage.');
     pane.ratio=ratio;pane.key=undefined;
    }
    if(!pane.drawn.length||right<=left||bottom<=top){show(pane,[]);continue;}
    const screenX=x-scrollX+left,screenY=y-scrollY+top;
    const svgOnly=!mask.runs.length&&!!pane.svgRuns?.length;
    const leaf=svgOnly?'icon':'text',mapped=motifMapped(palette,leaf),patternFill=selectedPatterns.has(leaf),patternGlow=selectedPatterns.has('glyphGlow');
    const tuning=effectivePaintTuning(palette,leaf,svgOnly?autoIcon:autoText);
    const key=JSON.stringify([screenX,screenY,left,top,right,bottom,revision,ratio,autoText,autoGlow,glow,spread,width,paint.fieldGlowTechnique,
     autoText?null:paint.color,autoGlow?null:paint.glowColor,backgroundKey,ac,mapped,tuning,svgOnly,motifMapped(palette,'textGlow'),autoContour,effectivePaintTuning(palette,'textContour'),patternFill,patternGlow]);
    if(key===pane.key&&!output.hidden)continue;
    pane.key=key;
    output.style.left=`${left}px`;output.style.top=`${top}px`;
    output.style.width=`${right-left}px`;output.style.height=`${bottom-top}px`;
    surface.setSize(Math.max(1,Math.round((right-left)*ratio)),Math.max(1,Math.round((bottom-top)*ratio)));
    composite.surface.value.set(screenX,screenY,right-left,bottom-top);
    composite.maskBounds.value.set(mask.x-left,mask.y-top,canvas.width/ratio,canvas.height/ratio);
    composite.backdropSize.value.set(field.width,field.height);
    composite.baseFill.value=patternFill?field.base[0]:mapped?field.base[2]:field.base[1];composite.baseContour.value=field.base[1];
    composite.emissionFill.value=patternGlow?field.base[0]:motifMapped(palette,'textGlow')?field.base[2]:field.base[1];
    composite.manualFill.value=!autoText&&!svgOnly;
    composite.fixedGlow.value=!autoGlow;
    if(!autoText){
     ink.setStyle(paint.color??'#eeeee8',THREE.LinearSRGBColorSpace);
     composite.manualFillColor.value.set(ink.r,ink.g,ink.b);
    }
    if(!autoGlow){
     ink.setStyle(paint.glowColor??paint.color??'#eeeee8',THREE.LinearSRGBColorSpace);
     composite.fixedColor.value.set(ink.r,ink.g,ink.b);
    }
    configureACSurface(composite,emission,ac,tuning);
    configureGlyphMaterials(composite,palette,svgOnly?'icon':'text',svgOnly?autoIcon:autoText);
    configureTextEdge(composite,palette,autoContour&&!svgOnly);
    composite.hasGlow.value=(!svgOnly||autoGlow)&&glow>0&&(spread>0||!ac.sharp);
    surface.render(ratio,ac,field.baseRevision,width,acContrastThickness(emission),fontSizeScale(paint));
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
  get metrics(){return {measurements,rasters,frames,visits,copies,svg:svgCoverage.metrics};},
  glowApplied(element:Element){return membership.get(element as HTMLElement)?.surface?.composite.hasGlow.value??false;},
  reason(element:PaintNode){
   if(failed)return 'The shared GPU glyph renderer failed.';
   if(element instanceof SVGSVGElement){
    return reasons.get(element)??svgCoverage.reason(element)??
     (membership.get(element)?.svgRouting===0?'Independent text and icon settings cannot share this paint batch.':undefined);
   }
   return reasons.get(element);
  },
  update(value:TextPalette|undefined,selected:ReadonlySet<PaintLeaf>=new Set()){
   const next=screenSpatialPalette(value,selected.size>0);
   if(sameValue([palette&&paintConsumerInputs(palette,['text','icon','textContour'],['glyphGlow']),[...patternTargets]],
    [next&&paintConsumerInputs(next,['text','icon','textContour'],['glyphGlow']),[...selected]])){palette=next;patternTargets=selected;return;}
   for(const pane of panes.values())pending.add(pane);
   palette=next;patternTargets=selected;
   useDocumentWallpaper(fieldHost,palette);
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
   if(palette){palette=undefined;patternTargets=new Set();useDocumentWallpaper(fieldHost);}
  },
 };
}
