import {pathIconCoverage} from './pathIcon.ts';
import {sameValue} from '../core/equality.ts';
import {motifMapped,effectiveMotifGlow,effectivePaintTuning,paintConsumerInputs} from '../scene/imageV2Settings.ts';
import {acEdgeContrastStrength,coreColorGaps} from '../properties/uiEdgeContrast.ts';
import {activeUiEmission,AC_GLOW_MAX_SPREAD,acEdgeThickness,acContrastThickness,acNeutralEdges,acBWThreshold,acNearTextRadius,acActiveSpread} from '../properties/uiEmission.ts';
import * as THREE from 'three';
import {createDocumentColorFields,screenSpatialPalette,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {configureACSurface,configureFixedGlyphGlow,glyphGlowActive,configureGlyphMaterials,configureGlyphFields,configureTextEdge,createGlyphPaintSurface,glyphPixelPresentation,measureGlyphRun,sameGlyphMask,type GlyphRun,type MaskLayout} from '../text/documentGpuGlow.ts';
import {textSlices} from '../text/textSlices.ts';
import {boundedGlyphMask,glyphIntersects,glyphRasterRatio} from '../text/glyphRasterLayout.ts';
import {TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {mipmapGlowPadding} from '../scene/mipmapTextGlow.ts';
import {createNativeSvgCoverage} from './nativeSvgCoverage.ts';
import {createSpatialPlacementIndex,clipsVisibleGlyphs} from './spatialPresentation.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {PaintLeaf} from '../scene/autoColorChannels.ts';
import {documentFontScale,FONT_SIZE,type ResolvedPaint} from '../properties/visual.ts';

const padding=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const acPadding=Math.max(padding,AC_GLOW_MAX_SPREAD+2);
const translation=/^matrix\(1, 0, 0, 1, -?[\d.]+, -?[\d.]+\)$/;
type PaintNode=HTMLElement|SVGSVGElement;
type SvgRun={element:SVGSVGElement;coverage:ImageBitmap|NonNullable<ReturnType<typeof pathIconCoverage>>;x:number;y:number;width:number;height:number};
const hidden=(element:PaintNode)=>element instanceof SVGSVGElement?'data-spatial-gpu-svg':'data-spatial-gpu-glyph';

function drawSvgRuns(canvas:HTMLCanvasElement, runs:readonly SvgRun[], mask:MaskLayout, ratio:number) {
 const ctx=canvas.getContext('2d')!;
 ctx.save();
 ctx.setTransform(ratio,0,0,ratio,0,0);
 ctx.globalCompositeOperation='lighter';
 for(const {coverage,x,y,width,height} of runs){
  if(typeof coverage==='function')coverage(ctx,x-mask.x,y-mask.y,width,height);
  else ctx.drawImage(coverage,x-mask.x,y-mask.y,width,height);
 }
 ctx.restore();
}
type Pane={
 owner:HTMLElement;elements:Set<HTMLElement>;clipped:boolean;dirty:boolean;
 surface?:ReturnType<typeof createGlyphPaintSurface>;mask?:MaskLayout;rasterMask?:MaskLayout;drawn:PaintNode[];symbols?:Set<SVGSVGElement>;svgRuns?:SvgRun[];svgRouting?:number;
 ratio?:number;key?:string;pad?:number;active:PaintNode[];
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
  if(field?.rebuilt||field?.base[0]!==previous?.base[0]||field?.base[1]!==previous?.base[1]||field?.baseGlow!==previous?.baseGlow||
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
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  if(includeSvg)for(const element of pane.symbols??[]){
   const rect=element.getBoundingClientRect();
   if(!rect.width||!rect.height)continue;
   const coverage=pathIconCoverage(element)??svgCoverage.read(element,rect,Math.min(devicePixelRatio||1,2));
   if(!coverage)continue;
   const run={element,coverage,x:rect.left-x,y:rect.top-y,width:rect.width,height:rect.height};
   left=Math.min(left,run.x);top=Math.min(top,run.y);
   right=Math.max(right,run.x+run.width);bottom=Math.max(bottom,run.y+run.height);
   svgs!.push(run);
  }
  const ordered=includeText?[...pane.elements].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1):[];
  for(const element of ordered){
   reasons.delete(element);
   const style=getComputedStyle(element),parts:GlyphRun[]=[];
   if(style.visibility!=='visible'||style.display==='none')continue;
   for(const {text,rect} of textSlices(element,true)){
    if(!text.trim()||!rect.width||!rect.height)continue;
    const glyph=measureGlyphRun(element,text,rect,style,x,y,parts.length===0,embolden);
    if(!glyph){parts.length=0;reasons.set(element,'Text shaping or transformation cannot be reconstructed by Canvas2D.');break;}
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
   return run.element!==previous.element||run.coverage!==previous.coverage||run.x!==previous.x||run.y!==previous.y||
    run.width!==previous.width||run.height!==previous.height;
  }))pane.ratio=undefined;
  pane.svgRuns=svgs;
  if(!runs.length&&!svgs?.length){pane.mask=undefined;pane.rasterMask=undefined;pane.ratio=undefined;return;}
  left=Math.floor(left)-pad;top=Math.floor(top)-pad;
  const mask={x:left,y:top,width:Math.ceil(right)+pad-left,height:Math.ceil(bottom)+pad-top,runs};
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
  const glow=sourceGlow,spread=acActiveSpread(ac);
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
    if(pane.dirty||pane.pad!==pad||pane.svgRouting!==svgRouting){
     measure(pane,x-scrollX,y-scrollY,paint.embolden??0,pad,includeSvg,includeText);
     pane.svgRouting=svgRouting;
    }
    const fullMask=pane.mask;
    if(!fullMask){show(pane,[]);continue;}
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
     fields=createDocumentColorFields(renderer,fieldHost,changed,()=>!patternTargets.size,true);
     updateField(fieldSpread);
     pending.delete(pane);
    }
    if(!field){show(pane,[]);continue;}
    const edge=renderer.capabilities.maxTextureSize,deviceRatio=devicePixelRatio||1;
    const left=Math.max(fullMask.x,pane.clipped?scrollX:Math.floor(scrollX-x));
    const top=Math.max(fullMask.y,pane.clipped?scrollY:Math.floor(scrollY-y));
    const right=Math.min(fullMask.x+fullMask.width,pane.clipped?scrollX+owner.clientWidth:Math.ceil(scrollX+innerWidth-x));
    const bottom=Math.min(fullMask.y+fullMask.height,pane.clipped?scrollY+owner.clientHeight:Math.ceil(scrollY+innerHeight-y));
    if(right<=left||bottom<=top){show(pane,[]);continue;}
    const viewport={x:left,y:top,width:right-left,height:bottom-top};
    const bounds=boundedGlyphMask(fullMask,viewport,pane.ratio===undefined?undefined:pane.rasterMask,pad,deviceRatio,edge);
    const ratio=glyphRasterRatio(bounds,deviceRatio,edge),outputRatio=glyphRasterRatio(viewport,deviceRatio,edge);
    if(pane.rasterMask!==bounds||pane.ratio!==ratio){
     // Preserve complete fragment groups: conceal a DOM element only after all
     // of its runs pass the shared shaping check. No new DOM measurement on scroll.
     const elements=bounds===fullMask?undefined:new Set(fullMask.runs.filter(run=>glyphIntersects(run,bounds)).map(run=>run.element));
     const mask:MaskLayout=bounds===fullMask?fullMask:{...bounds,runs:fullMask.runs.filter(run=>elements!.has(run.element))};
     pane.rasterMask=mask;
     rasters++;
     const svgs=bounds===fullMask?pane.svgRuns:pane.svgRuns?.filter(run=>glyphIntersects(run,bounds));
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
    const mask=pane.rasterMask!;
    if(!pane.drawn.length){show(pane,[]);continue;}
    const screenX=x-scrollX+left,screenY=y-scrollY+top;
    const svgOnly=!fullMask.runs.length&&!!pane.svgRuns?.length;
    const leaf=svgOnly?'icon':'text',mapped=motifMapped(palette,leaf),patternFill=selectedPatterns.has(leaf),patternContour=!svgOnly&&selectedPatterns.has('textContour'),patternGlow=selectedPatterns.has('glyphGlow');
    const tuning=effectivePaintTuning(palette,leaf,svgOnly?autoIcon:autoText);
    const key=JSON.stringify([screenX,screenY,left,top,right,bottom,revision,ratio,outputRatio,autoText,autoGlow,glow,spread,width,paint.fieldGlowTechnique,
     autoText?null:paint.color,autoGlow?null:paint.glowColor,backgroundKey,ac,mapped,tuning,svgOnly,motifMapped(palette,'textGlow'),autoContour,effectivePaintTuning(palette,'textContour'),patternFill,patternContour,patternGlow]);
    if(key===pane.key&&!output.hidden)continue;
    pane.key=key;
    const {pixelWidth,pixelHeight,offsetX,offsetY,outputWidth,outputHeight,exactCoverage}=glyphPixelPresentation(screenX,screenY,right-left,bottom-top,outputRatio,ratio);
    output.style.left=`${left+offsetX}px`;output.style.top=`${top+offsetY}px`;
    output.style.width=`${outputWidth}px`;output.style.height=`${outputHeight}px`;
    surface.setSize(pixelWidth,pixelHeight);
    composite.surface.value.set(screenX+offsetX,screenY+offsetY,outputWidth,outputHeight);
    composite.maskBounds.value.set(mask.x-left-offsetX,mask.y-top-offsetY,canvas.width/ratio,canvas.height/ratio);
    composite.exactCoverage.value=exactCoverage;
    composite.backdropSize.value.set(field.width,field.height);
    composite.documentBoldStroke.value=!svgOnly;
    configureGlyphFields(composite,field.base,patternFill,patternContour,patternGlow);
    composite.manualFill.value=!autoText&&!svgOnly;
    composite.fixedGlow.value=!autoGlow;
    if(!autoText){
     ink.setStyle(paint.color??'#eeeee8',THREE.LinearSRGBColorSpace);
     composite.manualFillColor.value.set(ink.r,ink.g,ink.b);
    }
    if(!autoGlow){
     configureFixedGlyphGlow(composite,ink,paint.glowColor??paint.color??'#eeeee8',palette,ac,leaf);
    }
    configureACSurface(composite,emission,ac,tuning);
    configureGlyphMaterials(composite,palette,svgOnly?'icon':'text',svgOnly?autoIcon:autoText);
    configureTextEdge(composite,palette,autoContour&&!svgOnly);
    composite.hasGlow.value=(!svgOnly||autoGlow)&&glyphGlowActive(glow,ac);
    surface.render(ratio,ac,field.baseRevision,width,acContrastThickness(emission),documentFontScale(paint.fontSize??FONT_SIZE.initial));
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
