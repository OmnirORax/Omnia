import {acSourceTuning,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {motifMapped,effectiveMotifGlow,effectivePaintTuning,automaticSurfaceAlpha,backgroundInkMaterial,windowContourClipMode,windowContourRenderGlow} from '../scene/imageV2Settings.ts';
import './spatialGpuChrome.css';
import {sameValue} from '../core/equality.ts';
import {acquireSpatialRenderer} from './spatialRenderer.ts';
import {createDocumentColorFields,screenSpatialPalette,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {createSpatialGeometryBatch,resolveBoxRadii,insetBoxCoverage,boxBorderInsets,compatibleBoxInset,rasterBoxCoverage,boxCoverageKey,boxCoverageBounds,containedBoxEmitter,type BoxCoverage,type GeometryPaint} from '../text/spatialGeometryBatch.ts';
import {activeUiEmission,acActiveSpread,AC_GLOW_MAX_SPREAD,acEdgeThickness,acContrastThickness,acNearTextRadius} from '../properties/uiEmission.ts';
import {createGlyphPaintSurface,configureACSurface,configureGlyphMaterials} from '../text/documentGpuGlow.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {parseSpatialInk as parseInk,type createSpatialPaintDiscovery,type PaintReporter,type PaintChange} from './spatialPaintDiscovery.ts';
import {createSpatialPlacementIndex,createWindowPaintSurface,packWindowPaint} from './spatialPresentation.ts';
import {patternSourceTargets,ruleAuto,ruleAutoGlow,paintLeafActive,type AutoColorRule} from '../scene/autoColors.ts';
import {shouldPresentContour} from './spatialContourSelection.ts';
import type {PaintLeaf} from '../scene/autoColorChannels.ts';

type ContourChannel='border'|'buttonBorder';
const glowChannel=(channel:ContourChannel)=>channel==='border'?'borderGlow':'buttonBorderGlow';
const patternSettings=(palette?:TextPalette)=>palette?.centerImagePixels&&({
 centerImagePixels:palette.centerImagePixels,repeatMotifs:palette.repeatMotifs,pixelMotifs:palette.pixelMotifs,
 motifFit:palette.motifFit,motifCrop:palette.motifCrop,motifCopies:palette.motifCopies,motifExtent:palette.motifExtent,
 motifGrouping:palette.motifGrouping,motifTuning:palette.motifTuning,scale:palette.scale,
});
const isContour=(channel:LocalBox['channel']):channel is ContourChannel=>channel==='border'||channel==='buttonBorder';
type LocalBox=GeometryPaint&{element:HTMLElement;channel:'background'|'button'|ContourChannel;ancestors?:HTMLElement[];glowOnly?:boolean;sharedEmitter?:boolean};
type Entry={
 root:HTMLElement;elements:Set<HTMLElement>;ordered:HTMLElement[];orderDirty:boolean;
 rects:Map<HTMLElement,DOMRect>;boxes:Map<HTMLElement,LocalBox[]>;paintDirty:Set<HTMLElement>;
 presentation:ReturnType<typeof createWindowPaintSurface>;rect?:DOMRect;local:LocalBox[];dirty:boolean;position:boolean;
 active:LocalBox[];outputKey?:readonly number[];surfaceKey?:readonly number[];localOrigin?:{left:number;top:number};
 acLayers?:Map<ContourChannel,{surface:ReturnType<typeof createGlyphPaintSurface>;output:HTMLCanvasElement;maskKey?:string;renderKey?:readonly unknown[]}>;
};
const translationMatrix=/^matrix\(1, 0, 0, 1, -?(?:\d*\.)?\d+, -?(?:\d*\.)?\d+\)$/;
const backdropHasEffect=(value:string)=>value!=='none'&&value!=='blur(0px)';
const boxAttr=(channel:LocalBox['channel'])=>isContour(channel)?'data-spatial-gpu-border':'data-spatial-gpu-background';
const px=(v:string)=>/^\d+(?:\.\d+)?px$/.test(v)?parseFloat(v):NaN;
const quantize=(n:number)=>Math.round(n*64)/64;
function shape(rect:DOMRect,style:CSSStyleDeclaration):(BoxCoverage&{uniform:boolean})|undefined{
 const corners=resolveBoxRadii(rect.width,rect.height,[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius]);
 const borders=[px(style.borderTopWidth),px(style.borderRightWidth),px(style.borderBottomWidth),px(style.borderLeftWidth)] as const;
 if(!corners||borders.some(n=>!Number.isFinite(n)))return;
 const uniform=borders.every(border=>border===borders[0]);
 return {width:quantize(rect.width),height:quantize(rect.height),...corners,border:uniform?borders[0]:0,borders:uniform?undefined:borders,uniform};
}
function createLayer(discovery:ReturnType<typeof createSpatialPaintDiscovery>){
 const {renderer,release}=acquireSpatialRenderer(fail);
 const canvas=renderer.domElement;

 const fieldHost=document.createElement('span'),batch=createSpatialGeometryBatch(renderer);
 const entries=new Map<Element,Entry>(),pending=new Set<Entry>();
 const placement=createSpatialPlacementIndex();
 let rule:AutoColorRule|undefined,palette:TextPalette|undefined,patternPalette:TextPalette|undefined;
 let patternTargets=new Set<PaintLeaf>();
 let fill={background:false,button:false,border:false,buttonBorder:false};
 let checkboxActive=false,clipWindow=false,backgroundMaterial:ACInkMaterial|undefined;
 const contourConfig=(p:TextPalette|undefined,r:AutoColorRule|undefined,channel:ContourChannel,native=false)=>{
  const leaf=glowChannel(channel),enabled=ruleAutoGlow(r,leaf)&&!native,profile=effectiveMotifGlow(p,leaf,enabled);
  // Clipping is a presentation mask, not a propagation DOF; compatible button
  // and window profiles still share their original emission layer.
  const ac=profile?(({clipInterior:_clip,clipInteriorMode:_mode,...rest})=>rest)(channel==='border'?windowContourRenderGlow(p,profile):profile):undefined;
  return {enabled,ac,native,mappedFill:motifMapped(p,channel),mappedGlow:motifMapped(p,leaf),tuning:effectivePaintTuning(p,channel,ruleAuto(r,channel))};
 };
 let contours={border:contourConfig(undefined,undefined,'border'),buttonBorder:contourConfig(undefined,undefined,'buttonBorder')};
 const elementPaint=new Map<HTMLElement,{background?:'background'|'button';contour:ContourChannel;hasBorder:boolean;managedGlow:boolean;sharedEmitter:boolean}>();
 const geometryReason=new WeakMap<Element,string>();
 let failureReason='The spatial field is unavailable.';
 let field:ReturnType<ReturnType<typeof createDocumentColorFields>['update']>;
 let frame=0,fieldDirty=true,closed=false,failed=false;
 let width=0,height=0,measurements=0,paintUpdates=0,geometryDirty=true;
 let geometryShapes:BoxCoverage[]=[];
 const routeRevision={background:0,button:0,border:0,buttonBorder:0};
 let layout:ReturnType<typeof packWindowPaint>,layoutKey='';
 let presentationMs=0,frames=0,visits=0,copies=0,acRasters=0,acDraws=0;
 const metrics={get draws(){return batch.metrics.draws+acDraws;},get bakes(){return batch.metrics.bakes+acRasters;},get acRasters(){return acRasters;},get measurements(){return measurements;},get paintUpdates(){return paintUpdates;},get presentationMs(){return presentationMs;},get frames(){return frames;},get visits(){return visits;},get copies(){return copies;}};
 const colors=createDocumentColorFields(renderer,fieldHost,()=>{fieldDirty=true;schedule();},true,true);
 function schedule(){
  if(!frame&&!closed&&!failed&&(pending.size||fieldDirty&&entries.size))frame=requestAnimationFrame(render);
 }
 function enqueue(entry:Entry){pending.add(entry);schedule();}
 function reposition(entry:Entry){entry.position=true;enqueue(entry);}
 function presentPaint(entry:Entry,active:LocalBox[]){
  if(entry.active.length!==active.length||entry.active.some((box,index)=>
   box.element!==active[index].element||box.channel!==active[index].channel||box.glow!==active[index].glow||box.glowOnly!==active[index].glowOnly)){
   for(const box of entry.active){
    if(!box.glowOnly)box.element.removeAttribute(boxAttr(box.channel));
    if(box.glow) box.element.removeAttribute('data-spatial-glow-replaced');
   }
   for(const box of active){
    if(!box.glowOnly)box.element.setAttribute(boxAttr(box.channel),'');
    if(box.glow)box.element.setAttribute('data-spatial-glow-replaced','');
   }
  }
  entry.active=active;
  entry.presentation.canvas.hidden=!active.some(box=>!isContour(box.channel));
  for(const layer of entry.acLayers?.values()??[])layer.output.hidden=!active.some(box=>isContour(box.channel));
  entry.root.toggleAttribute('data-spatial-gpu-paint',!!active.length);
 }
 function fallbackSurfaces(entries:Entry[],selected:ReadonlyMap<Entry,LocalBox[]>,reason:string){
  failureReason=reason;
  for(const entry of entries){
   // Contours have already rendered on their own canvases.
   presentPaint(entry,selected.get(entry)!.filter(box=>isContour(box.channel)));
   entry.outputKey=entry.surfaceKey=undefined;
  }
 }
 function fail(){failed=true;failureReason='The shared GPU renderer failed.';for(const entry of entries.values())presentPaint(entry,[]);}

 function update(entry:Entry){entry.dirty=true;reposition(entry);}
 const owners=new WeakMap<Element,Entry>();
 const sizes=new ResizeObserver(records=>{for(const {target} of records){const entry=owners.get(target);if(entry)update(entry);}});
 function onViewport(){for(const entry of entries.values())update(entry);}
 window.addEventListener('resize',onViewport);
 function transform(style:CSSStyleDeclaration,allowTranslation=false){
  return style.translate!=='none'||style.rotate!=='none'||style.scale!=='none'||style.perspective!=='none'||
   style.transform!=='none'&&!(allowTranslation&&translationMatrix.test(style.transform));
 }
 function measure(entry:Entry){
  const geometry=entry.dirty;
  if(geometry){
   placement.track(entry.root);
   measurements++;geometryDirty=true;entry.dirty=false;entry.local=[];entry.localOrigin=undefined;
   entry.rects.clear();entry.boxes.clear();
  }else paintUpdates+=entry.paintDirty.size;
  if(entry.orderDirty){
   entry.ordered=[...entry.elements].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
   entry.orderDirty=false;
  }
  const r=entry.rect!;
  const rejectRoot=(reason:string)=>{
   entry.boxes.clear();entry.local=[];entry.paintDirty.clear();geometryDirty=true;
   for(const element of entry.elements)geometryReason.set(element,reason);
  };
  if(!entry.root.isConnected)return;
  if(geometry)for(let parent:HTMLElement|null=entry.root;parent;parent=parent.parentElement){
   const style=getComputedStyle(parent),root=parent===entry.root;
   if(transform(style,root)||style.filter!=='none'||style.contain!=='none')
    return rejectRoot('The presentation is inside a transform, filter or containment the box compositor cannot reproduce.');
   if(!root&&style.backdropFilter!=='none'||root&&backdropHasEffect(style.backdropFilter))
    return rejectRoot('Backdrop filtering changes this presentation’s native compositing.');
   if(root&&(style.transform!=='none'||style.backdropFilter!=='none')){
    if(style.overflowX!=='visible'||style.overflowY!=='visible')
     return rejectRoot('The transformed presentation clips its border and outer halo.');
    entry.localOrigin={left:parseFloat(style.borderLeftWidth),top:parseFloat(style.borderTopWidth)};
   }
   // The top layer escapes its DOM ancestors' transforms, filters and clips.
   if(parent.matches(':is(:popover-open,:modal,:fullscreen)'))break;
  }
  const styles=new Map<Element,CSSStyleDeclaration>();
  const styleOf=(element:Element)=>{
   let style=styles.get(element);if(!style){style=getComputedStyle(element);styles.set(element,style);}return style;
  };
  const recompute=(element:HTMLElement,boxes:LocalBox[])=>{
   geometryReason.delete(element);
   const parts=elementPaint.get(element)!,style=styleOf(element),native=discovery.nativePaint(element);
   const box=entry.rects.get(element);
   if(!native||!box)return;
   const boxClip=style.backgroundClip;
   if(style.visibility!=='visible'||style.appearance!=='none'&&element.matches(':is(input,textarea,select)')||
    transform(style,element===entry.root)||style.clipPath!=='none'||style.maskImage!=='none'||native.backgroundImage!=='none'||
    boxClip!=='border-box'&&boxClip!=='padding-box'||style.mixBlendMode!=='normal'||style.filter!=='none'||backdropHasEffect(style.backdropFilter)){
    geometryReason.set(element,'Native widget, clipping, image, mask, blend, transform or filter requires native box paint.');return;
   }
   const ancestors:HTMLElement[]=[];
   if(element!==entry.root){
    if(style.position==='absolute'||style.position==='sticky'){
     geometryReason.set(element,'A positioned descendant must keep its own native paint order.');return;
    }
    for(let parent:HTMLElement|null=element;parent&&parent!==entry.root;parent=parent.parentElement){
     const layer=styleOf(parent),paint=discovery.nativePaint(parent);
     const alpha=paint?parseInk(paint.backgroundColor)?.[3]:parseInk(layer.backgroundColor)?.[3];
     const hasFill=entry.boxes.get(parent)?.some(box=>!isContour(box.channel));
     if(parent!==element&&hasFill&&alpha)ancestors.push(parent);
     if(layer.opacity!=='1'||layer.zIndex!=='auto'||layer.isolation!=='auto'||layer.position==='fixed'||transform(layer)||
      layer.filter!=='none'||backdropHasEffect(layer.backdropFilter)||layer.clipPath!=='none'||layer.maskImage!=='none'||layer.mixBlendMode!=='normal'||
      (parent!==element&&(layer.overflowX!=='visible'||layer.overflowY!=='visible'||(paint?.backgroundImage??layer.backgroundImage)!=='none'||
       (!hasFill&&alpha!==0)))){
      geometryReason.set(element,'An intervening layer or clip prevents moving this paint to the shared box presentation.');return;
     }
    }
   }
   const coverage=shape(box,style);
   if(!coverage){geometryReason.set(element,'Box size or corner radii cannot be represented by the cached mask.');return;}
   const x=box.x,y=box.y,background=parts.background;
   const ink=parseInk(native.backgroundColor);
   const insets=boxBorderInsets(coverage),insetCompatible=coverage.uniform||compatibleBoxInset(coverage,insets);
   if((background||parts.sharedEmitter)&&ink&&(boxClip==='border-box'||insetCompatible)&&element.style.getPropertyPriority('background-color')!=='important'){
    const inset=boxClip==='padding-box'?insets:[0,0,0,0] as const;
    const fillShape=inset.some(n=>n>0)?insetBoxCoverage(coverage,inset):coverage;
    if(fillShape.width>0&&fillShape.height>0)boxes.push({element,ancestors,shape:fillShape,x:x+inset[3],y:y+inset[0],channel:parts.sharedEmitter?'buttonBorder':background!,alpha:ink[3],sharedEmitter:parts.sharedEmitter,
     brightness:native.backgroundBrightness});
   }
   const first=insets.findIndex(n=>n>0),outline=first>=0?parseInk(native.borderColors[first]):undefined;
   const solid=['top','right','bottom','left'].every((side,i)=>!insets[i]||
    style.getPropertyValue(`border-${side}-style`)==='solid'&&native.borderColors[i]===native.borderColors[first]);
   const nativeBorder=parts.hasBorder&&first>=0&&solid&&insetCompatible&&outline&&style.borderImageSource==='none'&&
    !['border','border-color','border-top-color','border-left-color','border-bottom-color','border-right-color'].some(key=>element.style.getPropertyPriority(key)==='important');
   if(nativeBorder||parts.managedGlow)
    boxes.push({element,ancestors,shape:coverage,x,y,channel:parts.contour,alpha:nativeBorder?outline[3]:0,ring:true,
     brightness:native.borderBrightness});
   if(!boxes.length)geometryReason.set(element,'No compatible solid fill or single-ink solid border mask could be generated.');
  };
  const scrollX=entry.root.scrollLeft,scrollY=entry.root.scrollTop;
  const affected=geometry?entry.ordered:[...entry.paintDirty].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
  for(const element of affected){
   if(geometry){
    const box=element.getBoundingClientRect(),scrolls=element!==entry.root;
    entry.rects.set(element,new DOMRect(box.left-r.left+(scrolls?scrollX:0),box.top-r.top+(scrolls?scrollY:0),box.width,box.height));
   }
   const old=entry.boxes.get(element),boxes:LocalBox[]=[];
   recompute(element,boxes);entry.boxes.set(element,boxes);
   if(boxes.length!==old?.length||boxes.some((box,i)=>{
    const shape=old[i].shape;
    return box.shape.width!==shape.width||box.shape.height!==shape.height||!sameValue(boxBorderInsets(box.shape),boxBorderInsets(shape))||
     box.shape.radii.some((radius,j)=>radius!==shape.radii[j])||!sameValue(box.shape.radiiY,shape.radiiY);
   }))geometryDirty=true;
  }
  entry.paintDirty.clear();
  entry.local=entry.ordered.flatMap(element=>entry.boxes.get(element)??[]);
 }
 function select(entry:Entry){
  const boxes:LocalBox[]=[],emitters:LocalBox[]=[],painted=new Set<Element>();
  const scrollX=entry.root.scrollLeft,scrollY=entry.root.scrollTop,r=entry.rect!;
  for(const box of entry.local){
   if(box.element!==entry.root){
    const local=entry.rects.get(box.element)!;
    if(local.left-scrollX<0||local.top-scrollY<0||local.right-scrollX>r.width||local.bottom-scrollY>r.height)continue;
   }
   if(box.sharedEmitter){
    if(checkboxActive&&box.alpha>0&&box.ancestors?.every(ancestor=>painted.has(ancestor))){
     emitters.push({...box,x:box.x-scrollX,y:box.y-scrollY,glow:true,glowOnly:true});
    }
    continue;
   }
   const auto=fill[box.channel];
   const halo=isContour(box.channel)&&!!elementPaint.get(box.element)?.managedGlow&&contours[box.channel].enabled&&!!contours[box.channel].ac;
   if(!shouldPresentContour(auto,box.alpha,halo))continue;
   if(box.ancestors?.some(ancestor=>!painted.has(ancestor)))continue;
   const x=box.x-(box.element===entry.root?0:scrollX),y=box.y-(box.element===entry.root?0:scrollY);
   const tuning=effectivePaintTuning(palette,box.channel,auto),surface=!isContour(box.channel);
   boxes.push({...box,x,y,alpha:auto?(surface?automaticSurfaceAlpha(box.alpha,tuning):box.alpha):0,brightness:surface?box.brightness*tuning.brightness:1,glow:halo,glowOnly:halo&&(!auto||!box.alpha)});
   if(!isContour(box.channel))painted.add(box.element);
  }
  // Share an existing emission group with compatible glow, regardless of which
  // elements supplied its geometry. Never create or enlarge a propagation domain.
  if(emitters.length){
   const profile=effectiveMotifGlow(palette,'buttonBorderGlow',true),mapped=contours.buttonBorder.mappedGlow;
   const shared=sameValue(contours.border,contours.buttonBorder);
   const groups=(shared?['border']:['buttonBorder','border']) as ContourChannel[];
   let remaining=emitters;
   for(const channel of groups){
    const config=contours[channel];
    if(!config.enabled||!config.ac||config.mappedGlow!==mapped||!sameValue(config.ac,profile))continue;
    const members=boxes.filter(b=>isContour(b.channel)&&(shared||b.channel===channel)&&!b.sharedEmitter);
    if(!members.some(b=>b.glow))continue;
    const bounds=boxCoverageBounds(members);
    remaining=remaining.filter(emitter=>{
     if(!containedBoxEmitter(bounds,emitter))return true;
     boxes.push({...emitter,channel});return false;
    });
    if(!remaining.length)break;
   }
  }
  return boxes;
 }
 function sameBoxes(previous:LocalBox[],next:LocalBox[]){
  return previous.length===next.length&&previous.every((a,i)=>{
   const b=next[i];
   return a.element===b.element&&a.channel===b.channel&&a.x===b.x&&a.y===b.y&&a.alpha===b.alpha&&
    a.brightness===b.brightness&&a.glow===b.glow&&a.glowOnly===b.glowOnly&&a.ring===b.ring&&sameValue(a.shape,b.shape);
  });
 }
 function clearAC(entry:Entry,keep?:ReadonlySet<ContourChannel>){
  for(const [channel,layer] of entry.acLayers??[]){if(keep?.has(channel))continue;layer.surface.dispose();layer.output.remove();entry.acLayers!.delete(channel);}
 }
 function renderAC(entry:Entry,boxes:LocalBox[],channel:ContourChannel){
  const emission=activeUiEmission(palette),config=contours[channel],ac=config.ac,autoGlow=config.enabled,r=entry.rect!;
  if(!ac||!field)return;
  // Same stable maximum padding as UI glyphs, only when emission is active.
  const pad=autoGlow?AC_GLOW_MAX_SPREAD+2:Math.ceil(Math.max(acEdgeThickness(emission),acContrastThickness(emission),acNearTextRadius(emission)))+2;
  const bounds=boxCoverageBounds(boxes)!;
  const left=bounds[0]-pad,top=bounds[1]-pad,right=bounds[2]+pad,bottom=bounds[3]+pad;
  const w=right-left,h=bottom-top,edge=Math.min(4096,renderer.capabilities.maxTextureSize);
  const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(4_194_304/(w*h)),edge/Math.max(w,h));
  const clip=channel==='border'&&clipWindow,interiors=clip?boxes.filter(b=>b.channel==='border'&&b.ring&&!b.sharedEmitter):[];
   const maskKey=boxCoverageKey(boxes,[left,top,w,h],ratio)+(clip?boxCoverageKey(interiors,[left,top,w,h],ratio):'');
  const layers:NonNullable<Entry['acLayers']>=entry.acLayers??=new Map();
  let layer=layers.get(channel);
  if(!layer){
   const output=createWindowPaintSurface(entry.root).canvas;
   entry.presentation.canvas.after(output);
   layer={output,surface:createGlyphPaintSurface(entry.root,fail,()=>{if(layer)layer.renderKey=undefined;entry.outputKey=undefined;enqueue(entry);},output)};layers.set(channel,layer);
  }
  const surface=layer.surface;
  const renderKey=[maskKey,r.left,r.top,entry.localOrigin,field.baseRevision,field.base[0],field.base[1],field.base[2],patternTargets.has(channel),patternTargets.has(glowChannel(channel)),field.width,field.height,routeRevision[channel]];
  // Texture identities and numeric revisions are stable across unrelated edits.
  if(layer.renderKey?.every((v,i)=>v===renderKey[i])&&layer.renderKey.length===renderKey.length&&!layer.output.hidden)return;
  if(layer.maskKey!==maskKey){
   surface.rasterizeCoverage(canvas=>{
    canvas.width=Math.ceil(w*ratio);canvas.height=Math.ceil(h*ratio);
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('AC box coverage unavailable');
    rasterBoxCoverage(ctx,boxes,left,top,ratio,interiors);
   });
   layer.maskKey=maskKey;acRasters++;
  }
  const u=surface.composite,output=surface.output,origin=entry.localOrigin;
  output.style.left=`${(origin?-origin.left:r.left)+left}px`;
  output.style.top=`${(origin?-origin.top:r.top)+top}px`;
  output.style.width=`${w}px`;output.style.height=`${h}px`;
  surface.setSize(Math.ceil(w*ratio),Math.ceil(h*ratio));
  u.surface.value.set(r.left+left,r.top+top,w,h);
  u.maskBounds.value.set(0,0,surface.canvas.width/ratio,surface.canvas.height/ratio);
  u.backdropSize.value.set(field.width,field.height);
  u.baseFill.value=field.base[patternTargets.has(channel)?0:config.mappedFill?2:1];u.baseContour.value=field.base[1];
  u.emissionFill.value=field.base[patternTargets.has(glowChannel(channel))?0:config.mappedGlow?2:1];
  u.manualFill.value=false;u.fixedGlow.value=false;u.clipWindowGlow.value=clip;
  u.hasGlow.value=autoGlow&&(acActiveSpread(ac)>0||!ac.sharp);
  configureACSurface(u,emission,ac,config.tuning);
  configureGlyphMaterials(u,palette,channel);
  surface.render(ratio,ac,field.baseRevision,acEdgeThickness(emission),acContrastThickness(emission));
  layer.renderKey=renderKey;acDraws++;copies++;
 }
 function render(){
  frame=0;
  if(!entries.size)return;
  frames++;
  try{
   let fieldChanged=false;
   if(fieldDirty){
    fieldDirty=false;
    const previous=field;
    field=colors.update(0);
    fieldChanged=!!field?.rebuilt||field?.base[0]!==previous?.base[0]||field?.base[1]!==previous?.base[1]||field?.base[2]!==previous?.base[2]||field?.width!==previous?.width||field?.height!==previous?.height;
    if(fieldChanged)for(const entry of entries.values())if(entry.active.length||entry.local.some(box=>fill[box.channel]))pending.add(entry);
   }
   const canPaint=!!field;
   const pad=2;
   failureReason=canPaint?'This paint could not be presented with its native stacking order.':'The spatial field is unavailable.';
   const changed=[...pending];pending.clear();
   const selections=new Map<Entry,LocalBox[]>(),combined=new Map<Entry,LocalBox[]>();
   const outputKeys=new Map<Entry,readonly number[]>();
   for(const entry of changed){
    visits++;
    if(entry.position||!entry.rect){
     const r=entry.root.getBoundingClientRect();
     if(!entry.rect||r.width!==entry.rect.width||r.height!==entry.rect.height)entry.dirty=true;
     entry.rect=r;entry.position=false;
    }
    if(entry.dirty||entry.paintDirty.size)measure(entry);
    const boxes=canPaint?select(entry):[];
    if(!boxes.length){
     clearAC(entry);
     if(entry.active.length)presentPaint(entry,[]);
     entry.outputKey=entry.surfaceKey=undefined;
     continue;
    }
    const {left,top,width,height}=entry.rect!,origin=entry.localOrigin;
    const placementKey=[left,top,width,height,origin?.left??Infinity,origin?.top??Infinity];
    const key=[...placementKey,...(['background','button','border','buttonBorder'] as const).map(channel=>boxes.some(b=>b.channel===channel)?routeRevision[channel]:-1)];
    if(!fieldChanged&&sameValue(key,entry.outputKey)&&sameBoxes(entry.active,boxes))continue;
    const borders=boxes.filter(box=>isContour(box.channel)),surfaces=boxes.filter(box=>!isContour(box.channel));
    const groups=new Map<ContourChannel,LocalBox[]>();
    const shared=sameValue(contours.border,contours.buttonBorder);
    for(const box of borders){const channel=shared?'border':box.channel as ContourChannel;const group=groups.get(channel);if(group)group.push(box);else groups.set(channel,[box]);}
    clearAC(entry,new Set(groups.keys()));
    for(const [channel,group] of groups)renderAC(entry,group,channel);
    if(!surfaces.length){entry.surfaceKey=undefined;entry.outputKey=key;presentPaint(entry,boxes);continue;}
    const surfaceKey=[...placementKey,...(['background','button'] as const).map(channel=>surfaces.some(b=>b.channel===channel)?routeRevision[channel]:-1)];
    if(!fieldChanged&&sameValue(surfaceKey,entry.surfaceKey)&&sameBoxes(entry.active.filter(b=>!isContour(b.channel)),surfaces)){
     entry.outputKey=key;presentPaint(entry,boxes);continue;
    }
    entry.surfaceKey=surfaceKey;
    combined.set(entry,boxes);selections.set(entry,surfaces);
    outputKeys.set(entry,key);
   }
   if(!selections.size)return;
   // The coverage atlas is shared by every group. The presentation atlas contains
   // just the outputs being replaced in this frame, so clean canvases stay intact.
   if(geometryDirty){geometryShapes=[...entries.values()].flatMap(e=>e.local.filter(p=>!isContour(p.channel)).map(p=>p.shape));geometryDirty=false;}
   const active=[...selections.keys()];
   const sizes=active.map(({rect:r})=>({width:Math.ceil(r!.width)+2*pad,height:Math.ceil(r!.height)+2*pad}));
   const signature=sizes.map(s=>`${s.width}:${s.height}`).join(',');
   if(signature!==layoutKey||!layout){
    layoutKey=signature;
    layout=packWindowPaint(sizes,Math.min(4096,renderer.capabilities.maxTextureSize));
   }
   if(!layout||layout.width*layout.height>4_194_304){
    fallbackSurfaces(active,combined,'The box presentation atlas exceeded its size budget.');
    return;
   }
   width=layout.width;height=layout.height;
   const paints:GeometryPaint[]=[];
   for(const [index,entry] of active.entries()){
    const r=entry.rect!,tile=layout.tiles[index];
    const offset=[tile.x+pad-r.left,tile.y+pad-r.top] as const;
    const tileClip=[r.left-pad,r.top-pad,r.left-pad+tile.width,r.top-pad+tile.height] as const;
    for(const local of selections.get(entry)!){
     const target=local.channel==='background'||local.channel==='button'?local.channel:undefined;
     const pattern=patternPalette?.centerImagePixels===true&&(local.sharedEmitter?patternTargets.has('checkbox'):!!target&&patternTargets.has(target));
     paints.push({...local,materialSlot:local.channel==='background'?0:1,ink:local.ink??(pattern?undefined:motifMapped(palette,local.channel)?[0,0,0,-2]:undefined),pattern,x:r.left+local.x,y:r.top+local.y,clip:tileClip,offset});
    }
   }
   batch.setMaterials(acSourceTuning(activeUiEmission(palette)),[backgroundMaterial,effectivePaintTuning(palette,'button').material]);
   batch.setField(field?.base[1],field?.base[2],field?.base[0],field?.width??innerWidth,field?.height??innerHeight);
   if(!batch.setGeometry(paints,geometryShapes)){
    fallbackSurfaces(active,combined,'The box coverage atlas exceeded its size budget.');
    return;
   }
   if(canvas.width!==width||canvas.height!==height)renderer.setSize(width,height,false);
   batch.render(width,height);
   const start=performance.now();
   for(const [index,entry] of active.entries()){
    const r=entry.rect!,origin=entry.localOrigin;
    entry.presentation.present(canvas,layout.tiles[index],(origin?-origin.left:r.left)-pad,(origin?-origin.top:r.top)-pad);
    copies++;
    entry.outputKey=outputKeys.get(entry);
    presentPaint(entry,combined.get(entry)??selections.get(entry)!);
   }
   presentationMs+=performance.now()-start;
  }catch{fail();}
 }
 function updateAppearance(nextRule:AutoColorRule|undefined,value:TextPalette|undefined,_paint:ResolvedPaint){
  rule=nextRule;
  const clipMode=windowContourClipMode(value,ruleAutoGlow(rule,'borderGlow'));
   const nativeWindow=clipMode==='native',nextClipWindow=clipMode==='spatial';
  const nextPatternTargets=patternSourceTargets(rule,value,['background','button','border','buttonBorder','borderGlow','buttonBorderGlow','checkbox']);
  if(nativeWindow){nextPatternTargets.delete('border');nextPatternTargets.delete('borderGlow');}
  const nextPattern=nextPatternTargets.size?value:undefined;
  const next=rule?.enabled?screenSpatialPalette(value,!!nextPattern):undefined;
  const patternChanged=!sameValue([patternSettings(nextPattern),[...nextPatternTargets]],[patternSettings(patternPalette),[...patternTargets]]);
  const before=activeUiEmission(palette),emission=activeUiEmission(next);
  const nextContours={border:contourConfig(next,rule,'border',nativeWindow),buttonBorder:contourConfig(next,rule,'buttonBorder')};
  const nextBackgroundMaterial=backgroundInkMaterial(next);
   const nextFill={background:ruleAuto(rule,'background'),button:ruleAuto(rule,'button'),border:ruleAuto(rule,'border')&&!nativeWindow,buttonBorder:ruleAuto(rule,'buttonBorder')};
  const changed=new Set<LocalBox['channel']>();
  for(const channel of ['background','button','border','buttonBorder'] as const){
   const on=nextFill[channel],was=fill[channel];
   const patternRelevant=nextPatternTargets.has(channel)||patternTargets.has(channel)||
    isContour(channel)&&(nextPatternTargets.has(glowChannel(channel))||patternTargets.has(glowChannel(channel)))||
    channel==='buttonBorder'&&(nextPatternTargets.has('checkbox')||patternTargets.has('checkbox'));
   const different=on!==was||channel==='border'&&nextClipWindow!==clipWindow||on&&(isContour(channel)?
    !sameValue(contours[channel],nextContours[channel])||!sameValue(before,emission):
    !sameValue(effectivePaintTuning(palette,channel),effectivePaintTuning(next,channel))||channel==='background'&&!sameValue(backgroundMaterial,nextBackgroundMaterial)||motifMapped(palette,channel)!==motifMapped(next,channel))||
    patternChanged&&patternRelevant;
   if(different){routeRevision[channel]++;changed.add(channel);}
  }
  const nextCheckbox=paintLeafActive(rule,'ordinary','checkbox')||paintLeafActive(rule,'motif','checkbox');
  if(nextCheckbox!==checkboxActive||nextCheckbox&&(!sameValue(effectiveMotifGlow(palette,'buttonBorderGlow',true),effectiveMotifGlow(next,'buttonBorderGlow',true))||contours.buttonBorder.mappedGlow!==nextContours.buttonBorder.mappedGlow)){checkboxActive=nextCheckbox;routeRevision.buttonBorder++;changed.add('buttonBorder');}
  if(!sameValue(next,palette)){
   palette=next;fieldDirty=true;
   useDocumentWallpaper(fieldHost,Object.values(nextFill).some(Boolean)||nextCheckbox?palette:undefined);
  }else if(!sameValue(nextFill,fill)){
   fieldDirty=true;useDocumentWallpaper(fieldHost,Object.values(nextFill).some(Boolean)||nextCheckbox?palette:undefined);
  }
  if(changed.size)for(const entry of entries.values())if(entry.local.some(box=>changed.has(box.channel)))pending.add(entry);
  patternPalette=nextPattern;patternTargets=nextPatternTargets;
  fill=nextFill;contours=nextContours;clipWindow=nextClipWindow;backgroundMaterial=nextBackgroundMaterial;
  schedule();
 }
 function remove(entry:Entry){
  clearAC(entry);presentPaint(entry,[]);entries.delete(entry.root);placement.remove(entry.root);pending.delete(entry);geometryDirty=true;
  for(const element of [entry.root,...entry.elements])if(owners.get(element)===entry){owners.delete(element);sizes.unobserve(element);}
  entry.presentation.canvas.remove();
 }
 const membership=new WeakMap<HTMLElement,Entry>();
 function discover(changes:readonly PaintChange[]){
  for(const {element,entry:paint,geometry} of changes){
   if(!(element instanceof HTMLElement))continue;
   const before=membership.get(element);
   const owner=paint?.owner;
   const sharedEmitter=!!paint?.parts.some(part=>part.source==='shared solid emitter'&&!part.reason);
   const fill=!sharedEmitter&&paint?.parts.some(part=>part.source==='background-color'&&!part.reason);
   const contour=paint?.parts.some(part=>part.source==='border'&&!part.reason)?paint.contour:undefined;
   const glow=!!paint?.managedGlow&&paint.parts.some(part=>part.source==='box-shadow'&&!part.reason);
   const next=owner&&(fill||contour||glow||sharedEmitter)?owner:undefined;
   if(before&&before.root!==next){
    if(before.active.some(box=>box.element===element)){
     presentPaint(before,before.active.filter(box=>box.element!==element));
     before.outputKey=undefined;
    }
    before.elements.delete(element);before.rects.delete(element);before.boxes.delete(element);
    before.orderDirty=true;membership.delete(element);elementPaint.delete(element);
    if(element!==before.root){owners.delete(element);sizes.unobserve(element);}
    if(!before.elements.size)remove(before);
    else update(before);
   }
   if(!next){
    if(geometry&&!before){const parent=ownerOf(element);if(parent)update(parent);}
    continue;
   }
   const old=elementPaint.get(element);
   elementPaint.set(element,{background:fill?paint!.background:undefined,contour:paint!.contour,hasBorder:!!contour,managedGlow:glow,sharedEmitter});
   let group=entries.get(next);
   if(!group){
    group={root:next,elements:new Set(),ordered:[],orderDirty:true,rects:new Map(),boxes:new Map(),paintDirty:new Set(),
     presentation:createWindowPaintSurface(next),local:[],active:[],dirty:true,position:true};
    entries.set(next,group);owners.set(next,group);sizes.observe(next);
   }
   if(!group.elements.has(element)){
    group.elements.add(element);group.orderDirty=true;membership.set(element,group);owners.set(element,group);sizes.observe(element);
    update(group);
   }else if(geometry){group.orderDirty=true;update(group);}
   else{
    group.paintDirty.add(element);
    if(old?.background!==elementPaint.get(element)?.background){
     // An ancestor losing its fill changes which descendants can share the layer.
     for(const child of group.elements)if(element.contains(child))group.paintDirty.add(child);
    }
    enqueue(group);
   }
  }
 }
 function ownerOf(target:Element){
  for(let element:Element|null=target;element;element=element.parentElement){
   const entry=owners.get(element);
   if(entry)return entry;
  }
 }
 function positionWithin(target:Element,scrolling=false){
  for(const root of placement.within(target)){
   const entry=entries.get(root)!;
   if(scrolling&&root===target)enqueue(entry);else reposition(entry);
  }
 }
 const scroll=(event:Event)=>{
  if(event.target instanceof Element)positionWithin(event.target,true);
 };
 const report:PaintReporter=({element,owner,background,contour,managedGlow,parts},part)=>{
  if(parts.some(p=>p.source==='shared solid emitter')){
   if(part.source==='background-color')return {status:checkboxActive?'automatic':'manual',reason:'Native checkbox fill retains its independent ink.'};
   if(part.source==='shared solid emitter')return !checkboxActive?{status:'manual',reason:'Checkbox fill is off.'}:element.hasAttribute('data-spatial-glow-replaced')?{status:'automatic',reason:'Solid emitter shares an existing compatible emission mask.'}:{status:'unsupported',reason:'No compatible existing emission batch contains this fill.'};
  }
  if(!['background-color','border','box-shadow'].includes(part.source))return;
  const channel=part.source==='background-color'?background??'background':contour;
  if(!(part.source==='box-shadow'?ruleAutoGlow(rule,glowChannel(contour)):ruleAuto(rule,channel)))return {status:'manual',reason:`Auto ${channel} is off.`};
  if(contour==='border'&&contours.border.native&&part.source!=='background-color')return {status:'automatic',reason:'Native uniform window contour and outer shadow.'};
  const marker=part.source==='background-color'?'data-spatial-gpu-background':part.source==='border'?'data-spatial-gpu-border':'data-spatial-glow-replaced';
  if(element.hasAttribute(marker))return {status:'automatic',reason:'Shared AC coverage compositor.'};
  if(part.source==='background-color'&&element.hasAttribute('data-spatial-native-surface')&&document.documentElement.hasAttribute('data-spatial-auto-'+channel))return {status:'automatic',reason:'Native solid-fill fallback preserves paint order.'};
  const local=owner&&entries.get(owner)?.local.find(box=>box.element===element&&box.channel===channel);
  const maskReason=part.source==='background-color'?'The background clip, ink or priority prevents a compatible solid fill mask.':
   'This paint requires a supported single-ink solid border mask.';
  const reason=part.source==='box-shadow'&&!managedGlow?'The CSS shadow has no compatible resolved glow profile.':
   !owner?'No compatible positioned stacking context for shared box presentation.':
   geometryReason.get(element)??(local?failureReason:maskReason);
  return {status:'unsupported',reason};
 };
 const unsubscribe=discovery.subscribe(discover);
 const stopPlacement=discovery.onPlacement(target=>{
  positionWithin(target);
  const owner=ownerOf(target);if(owner&&owner.root!==target)update(owner);
 });
 return {
  metrics,report,
  start(){document.addEventListener('scroll',scroll,true);},
  update:updateAppearance,
  stop(){
   closed=true;cancelAnimationFrame(frame);sizes.disconnect();unsubscribe();stopPlacement();
   document.removeEventListener('scroll',scroll,true);
   for(const entry of entries.values())remove(entry);
   window.removeEventListener('resize',onViewport);
   colors.dispose();useDocumentWallpaper(fieldHost);batch.dispose();release();
  },
 };
}

export function spatialGpuChrome(discovery:ReturnType<typeof createSpatialPaintDiscovery>){
 try{const layer=createLayer(discovery);layer.start();return layer;}catch{return;}
}
