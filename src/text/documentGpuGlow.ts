import {motifMapped} from '../scene/imageV2Settings.ts';
import {acHueShift} from '../properties/uiEmission.ts';
import {acTextAccumulationScale} from '../scene/uiEmissionPropagationMath.mjs';
import {createNearTextMask} from './nearTextMask.ts';
import {acEdgeContrastIndex,acEdgeContrastStrength,acUsesInnerContour} from '../properties/uiEdgeContrast.ts';
import {v4GlowWeights} from '../properties/uiEmissionV4.ts';
import {createACGlyphPropagation} from './uiEmissionPropagation.ts';
import {activeUiEmission,activeACGlow,AC_GLOW_MAX_SPREAD,acTextEffectIndex,acEdgeThickness,acContrastThickness,acNeutralEdges,acBWThreshold,acNeutralThreshold,acNearTextRadius,acCoreRadiance,acTextEmissionEnabled,acTextureGlowEnabled,acActiveSpread,type ACGlowSettings,type ActiveUiEmission} from '../properties/uiEmission.ts';
import {acquireSpatialRenderer} from '../ui/spatialRenderer.ts';
import {createSpatialCoverageMask} from './spatialCoverageMask.ts';
import {createGaussianTextGlow} from '../scene/gaussianTextGlow.ts';
import type {FieldGlowTechnique} from '../properties/textGlow.ts';
import type {EditorView} from '@codemirror/view';
import * as THREE from 'three';
import {SELECTIVE_CONTRAST} from '../properties/imagePixelContrast.ts';
import {pixelContourValue} from '../properties/imagePixelContour.ts';
import {TEXT_GLOW_SPREAD,textGlowLayers} from '../properties/textGlow.ts';
import {createDocumentColorFields} from '../scene/documentWallpaper.ts';
import {createMipmapTextGlow,mipmapGlowPadding,sigmaToMipmapLod,type MipmapGlowOptions} from '../scene/mipmapTextGlow.ts';
import {documentGpuGlowPaint} from '../ui/palettePaint.ts';
import type {PixelLayout} from './imagePixelPresentation.ts';
import {visibleTextCenter} from './visibleTextCenter.ts';
import {createDocumentColorComposite,createDocumentContour,documentContourBoldWeight} from './documentColorComposite.ts';
import {textSlices} from './textSlices.ts';
import {CONTOUR_EMBOLDEN_STROKE_EM,MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';

const PAD=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const AC_PAD=Math.max(PAD,AC_GLOW_MAX_SPREAD+2);
const SCROLL_MARGIN=128;
const MAX_SURFACE_PIXELS=1_048_576;
const MAX_SURFACE_EDGE=4096;
const MAX_FIELD_COVERAGE_PIXELS=4_194_304;

type Bounds={x:number;y:number;width:number;height:number};
type Position=Bounds&{screenX:number;screenY:number;layerX:number;layerY:number};
export type GlyphRun=Bounds&{element:HTMLElement;first:boolean;stroke:number;contourStroke:number;strokeOpacity:number;contourBoldWeight:number;text:string;font:string;direction:'ltr'|'rtl';kerning:CanvasFontKerning;letterSpacing:string;wordSpacing:string};
export type MaskLayout=Bounds&{runs:GlyphRun[]};
type MeasuredGlow={position:Position;layout:MaskLayout};

function readPosition(view:EditorView,point:PixelLayout['point']):Position|undefined{
 if(Math.abs(view.scaleX-1)>.01||Math.abs(view.scaleY-1)>.01)return;
 const scroller=view.scrollDOM,rect=scroller.getBoundingClientRect();
 const screenX=rect.left+scroller.clientLeft,screenY=rect.top+scroller.clientTop;
 const width=scroller.clientWidth,height=scroller.clientHeight;
 if(!width||!height)return;
 const editor=view.dom.getBoundingClientRect();
 return {x:screenX-point.left,y:screenY-point.top,width,height,screenX,screenY,
  layerX:screenX-editor.left-view.dom.clientLeft,layerY:screenY-editor.top-view.dom.clientTop};
}
function covers(mask:Bounds,position:Position,pad=PAD){
 return position.x-pad>=mask.x&&position.y-pad>=mask.y&&
  position.x+position.width+pad<=mask.x+mask.width&&position.y+position.height+pad<=mask.y+mask.height;
}
function fieldMaskMargin(position:Position,pad:number){
 const ratio=Math.min(window.devicePixelRatio||1,2);
 const width=position.width+2*pad,height=position.height+2*pad;
 const pixelBudget=MAX_FIELD_COVERAGE_PIXELS/(ratio*ratio);
 // Reduce overscan before reducing the resolution of visible text.
 const areaRoom=(Math.sqrt((width-height)**2+4*pixelBudget)-width-height)/2;
 const edgeRoom=MAX_SURFACE_EDGE/ratio-Math.max(width,height);
 return Math.max(1,Math.min(SCROLL_MARGIN,Math.floor(Math.min(areaRoom,edgeRoom)/3)));
}
function readMask(position:Position,layout:PixelLayout,previous:MaskLayout|undefined,pad:number):MaskLayout{
 const margin=fieldMaskMargin(position,pad);
 const maskWidth=position.width+2*pad+3*margin,maskHeight=position.height+2*pad+3*margin;
 const keep=previous&&covers(previous,position,pad)&&previous.width<=maskWidth&&previous.height<=maskHeight?previous:undefined;
 const x=keep?.x??Math.floor(position.x/margin)*margin-pad-margin;
 const y=keep?.y??Math.floor(position.y/margin)*margin-pad-margin;
 const width=keep?.width??maskWidth;
 const height=keep?.height??maskHeight;
 const runs:GlyphRun[]=[];
 const local=(value:number)=>Math.round(value*64)/64;
 for(const run of layout.runs){
  const left=local(-run.x),top=local(-run.y),{element}=run;
  if(left+run.width<x||left>x+width||top+run.height<y||top>y+height)continue;
  const simple=!run.wrapped&&element.childNodes.length===1&&element.firstChild?.nodeType===Node.TEXT_NODE;
  const parts=simple?[{text:element.textContent??'',rect:{left:left+layout.point.left,top:top+layout.point.top,width:run.width,height:run.height},node:element.firstChild!}]:
   textSlices(element);
  const fragments:GlyphRun[]=[];
  let supported=true;
  for(const {text,rect,node} of parts){
   if(!text.trim())continue;
   const style=getComputedStyle(node.parentElement!);
   const glyph=measureGlyphRun(element,text,rect,style,layout.point.left,layout.point.top,fragments.length===0);
   if(!glyph){supported=false;break;}
   fragments.push(glyph);
  }
  if(supported)runs.push(...fragments);
 }
 return {x,y,width,height,runs};
}
export function measureGlyphRun(element:HTMLElement,text:string,rect:Pick<DOMRect,'left'|'top'|'width'|'height'>,
 style:CSSStyleDeclaration,left:number,top:number,first:boolean):GlyphRun|undefined{
 if(text.includes('\t')||style.textTransform!=='none'||style.fontVariantCaps!=='normal'||style.fontFeatureSettings!=='normal'||
  style.fontVariationSettings!=='normal')return;
 const stroke=parseFloat(style.webkitTextStrokeWidth)||0;
 const documentBold=!!style.getPropertyValue('--document-run-bold-scale');
 const strokeOpacity=documentBold
  ? Number(style.getPropertyValue('--document-bold-stroke-opacity'))*MAX_EMBOLDEN_STROKE_OPACITY/MAX_DOCUMENT_BOLD_STROKE_OPACITY
  : stroke>0?Number(style.getPropertyValue('--visual-text-bold-opacity')||1):0;
 const contourWeight=documentBold?700:Number(style.fontWeight);
 const local=(value:number)=>Math.round(value*64)/64;
 return {element,first,text,stroke:documentBold?0:stroke,strokeOpacity,contourStroke:documentBold?stroke:parseFloat(style.fontSize)*CONTOUR_EMBOLDEN_STROKE_EM,
  contourBoldWeight:documentContourBoldWeight(contourWeight,documentBold?strokeOpacity*.5:strokeOpacity),
  x:local(rect.left-left),y:local(rect.top-top),width:rect.width,height:rect.height,
  font:`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
  direction:style.direction==='rtl'?'rtl':'ltr',kerning:style.fontKerning as CanvasFontKerning,
  letterSpacing:style.letterSpacing==='normal'?'0px':style.letterSpacing,wordSpacing:style.wordSpacing==='normal'?'0px':style.wordSpacing};
}
export function sameGlyphMask(a:MaskLayout|undefined,b:MaskLayout){
 return a?.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&a.runs.length===b.runs.length&&a.runs.every((old,i)=>{
  const next=b.runs[i];
  return old.first===next.first&&old.stroke===next.stroke&&old.contourStroke===next.contourStroke&&old.strokeOpacity===next.strokeOpacity&&old.contourBoldWeight===next.contourBoldWeight&&old.text===next.text&&old.font===next.font&&old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height&&
   old.direction===next.direction&&old.kerning===next.kerning&&old.letterSpacing===next.letterSpacing&&old.wordSpacing===next.wordSpacing;
 });
}
export function rasterDocumentGlyphMask(canvas:HTMLCanvasElement,layout:MaskLayout,ratio:number,filledCanvas?:HTMLCanvasElement){
 canvas.width=Math.ceil(layout.width*ratio);canvas.height=Math.ceil(layout.height*ratio);
 const ctx=canvas.getContext('2d');
 if(!ctx)return [];
 ctx.scale(ratio,ratio);
 // Red holds native coverage, green controls inset contour width, blue holds the added stroke.
 ctx.globalCompositeOperation='lighter';
 ctx.strokeStyle='#00f';
 ctx.lineJoin='round';
 let filled:CanvasRenderingContext2D|null=null;
 if(filledCanvas){
  filledCanvas.width=canvas.width;filledCanvas.height=canvas.height;
  filled=filledCanvas.getContext('2d');
  if(!filled)throw Error('Document fill mask unavailable');
  filled.scale(ratio,ratio);
  filled.fillStyle=filled.strokeStyle='#fff';
  filled.lineJoin='round';
 }
 const drawn:number[]=[];
 const painters=filled?[ctx,filled]:[ctx];
 let configured:GlyphRun|undefined;
 const configure=(run:GlyphRun)=>{
  if(configured===run)return;
  configured=run;
  for(const painter of painters){
   painter.font=run.font;
   painter.direction=run.direction;
   painter.textAlign=run.direction==='rtl'?'right':'left';
   painter.fontKerning=run.kerning;
   painter.letterSpacing=run.letterSpacing;
   painter.wordSpacing=run.wordSpacing;
  }
 };
 let pending:{run:GlyphRun;baseline:number}[]=[];
 let first=0,supported=true;
 const flush=()=>{
  if(!pending.length||!supported)return;
  for(const {run,baseline} of pending){
   configure(run);
   const x=run.x-layout.x+(run.direction==='rtl'?run.width:0),y=run.y-layout.y+baseline;
   if(run.strokeOpacity>0){
    ctx.globalAlpha=run.strokeOpacity;
    ctx.lineWidth=run.contourStroke;
    ctx.strokeText(run.text,x,y);
    ctx.globalAlpha=1;
   }
   ctx.fillStyle='#f00';
   ctx.fillText(run.text,x,y);
   if(run.contourBoldWeight>0){
    ctx.fillStyle='#0f0';
    ctx.globalAlpha=run.contourBoldWeight;
    ctx.fillText(run.text,x,y);
    ctx.globalAlpha=1;
   }
   if(filled){
    filled.fillText(run.text,x,y);
    if(run.stroke>0){filled.lineWidth=run.stroke;filled.strokeText(run.text,x,y);}
   }
  }
  drawn.push(first);
 };
 for(const [index,run] of layout.runs.entries()){
  if(run.first){flush();first=index;pending=[];supported=true;}
  if(!supported)continue;
  configure(run);
  const metrics=ctx.measureText(run.text);
  // Only conceal an element after every visible run passes the shaping check.
  supported=Math.abs(metrics.width-run.width)<=Math.max(1.5,run.width*.015);
  if(supported)pending.push({run,baseline:metrics.fontBoundingBoxAscent});
 }
 flush();
 return drawn;
}
/** Configure AC independently of the shape producer. */
export function configureACSurface(u:ReturnType<typeof createDocumentColorComposite>['uniforms'],emission?:ActiveUiEmission,ac?:ACGlowSettings){
 u.uiEmission.value=!!emission;
 u.acPale.value=ac?emission?.paleAmount??0:0;
 u.acVisibleColorOnly.value=ac?acBWThreshold(emission):0;
 u.acNeutralThreshold.value=acNeutralThreshold(emission);
 u.acNeutralEdges.value=!!ac&&acNeutralEdges(emission);
 u.acTextEffect.value=ac?acTextEffectIndex(emission?.textEffect):0;
 u.acEdgeContrast.value=ac?acEdgeContrastIndex(emission?.edgeContrast):0;
 u.acEdgeStrength.value=acEdgeContrastStrength(emission);
 u.uiBackgroundTuning.value.set(emission?.backgroundBrightness??1,emission?.backgroundOffset??0,emission?.backgroundMode==='local'?2:Number(emission?.backgroundMode==='highlights'));
 u.acLocalRadius.value=ac?acNearTextRadius(emission):0;
}

export function createGlyphPaintSurface(layer:HTMLElement,onLoss:()=>void,onEmissionReady:()=>void=()=>{},existingOutput?:HTMLCanvasElement){
 const output=existingOutput??document.createElement('canvas'),presentation=output.getContext('2d');
 if(!presentation)throw Error('Document paint surface unavailable');
 const {renderer,release}=acquireSpatialRenderer(onLoss);
 if(!existingOutput)layer.append(output);
 const glow=createMipmapTextGlow(renderer);
 const canvas=document.createElement('canvas');
 const coverage=createSpatialCoverageMask(canvas,true,true);
 let filledCanvas:HTMLCanvasElement|undefined;
 let filledCoverage:ReturnType<typeof createSpatialCoverageMask>|undefined;
 let mask=coverage.texture;
 const halo=new THREE.WebGLRenderTarget(1,1,{format:THREE.RGBAFormat,depthBuffer:false});
 const contourMask=createDocumentContour(renderer);
 const composite=createDocumentColorComposite(mask,halo.texture,contourMask.texture);
 let contrastMask:ReturnType<typeof createDocumentContour>|undefined,contrastMaskKey='';
 let localMask:ReturnType<typeof createNearTextMask>|undefined,localMaskKey='';
 let gaussian:ReturnType<typeof createGaussianTextGlow>|undefined;
 let acPropagation:ReturnType<typeof createACGlyphPropagation>|undefined;
 let bakedTechnique:FieldGlowTechnique|undefined;
 let bakedMaskVersion=-1,bakedSpread=0,bakedContourVersion=-1,bakedContourWidth=0,bakedContourRatio=0;
 let viewportWidth=0,viewportHeight=0;
 function uploadCoverage(){
  const next=coverage.upload();
  if(next!==mask){mask=next;composite.uniforms.mask.value=mask;bakedMaskVersion=bakedContourVersion=-1;}
 }
 return {renderer,canvas,output,composite:composite.uniforms,
  rasterizeCoverage(draw:(canvas:HTMLCanvasElement)=>void){
   filledCoverage?.dispose();filledCoverage=undefined;filledCanvas=undefined;
   composite.uniforms.filledMask.value=null;composite.uniforms.hasFilledMask.value=false;
   draw(canvas);uploadCoverage();
  },
  rasterize(layout:MaskLayout,ratio:number){
   if(layout.runs.some(run=>run.stroke>0)){
    filledCanvas??=document.createElement('canvas');
    filledCoverage??=createSpatialCoverageMask(filledCanvas);
   }else if(filledCoverage){
    filledCoverage.dispose();filledCoverage=undefined;filledCanvas=undefined;
   }
   const drawn=rasterDocumentGlyphMask(canvas,layout,ratio,filledCanvas);
   composite.uniforms.filledMask.value=filledCoverage?.upload()??null;
   composite.uniforms.hasFilledMask.value=!!filledCoverage;
   uploadCoverage();
   return drawn;
  },
  setSize(width:number,height:number){
   if(viewportWidth===width&&viewportHeight===height&&output.width===width&&output.height===height)return;
   output.width=width;output.height=height;
   viewportWidth=width;viewportHeight=height;
  },
  render(options:MipmapGlowOptions,technique:FieldGlowTechnique='mipmap',contourWidth=1,ac?:ACGlowSettings,fieldRevision=0,contrastWidth=contourWidth){

    const pixelRatio=options.pixelRatio??1;
    if(ac){composite.uniforms.acEdgeRadius.value=contourWidth*pixelRatio;composite.uniforms.acContrastRadius.value=contrastWidth*pixelRatio;}
    if(composite.uniforms.shadowOpacity.value>0){
     const {width,height}=mask.image;
     composite.uniforms.shadowLod.value=sigmaToMipmapLod(SELECTIVE_CONTRAST.referenceFootprint*.5*pixelRatio,
      Math.max(0,Math.floor(Math.log2(Math.min(width,height)))));
    }
    const textContour=!!ac&&composite.uniforms.acTextEffect.value===1;
    const colorContour=!!ac&&acUsesInnerContour(composite.uniforms.acEdgeContrast.value)&&composite.uniforms.acEdgeStrength.value>0;
    const contour=textContour||colorContour;
    const primaryWidth=colorContour&&!textContour?contrastWidth:contourWidth;
    if((composite.uniforms.hasContour.value||contour)&&(bakedContourVersion!==mask.version||bakedContourWidth!==primaryWidth||bakedContourRatio!==pixelRatio)){
     contourMask.bake(mask,primaryWidth,pixelRatio);
      composite.uniforms.acContourRevision.value++;
     bakedContourVersion=mask.version;
     bakedContourWidth=primaryWidth;
     bakedContourRatio=pixelRatio;
    }
    const u=composite.uniforms;
    // AC has no motif contour; reuse its sampler slot for a distinct contrast mask.
    // Allocate and bake it only when two active inner contours actually differ.
    if(textContour&&colorContour&&contrastWidth!==contourWidth){
     contrastMask??=createDocumentContour(renderer);
     const key=JSON.stringify([mask.uuid,mask.version,contrastWidth,pixelRatio]);
     if(key!==contrastMaskKey){contrastMask.bake(mask,contrastWidth,pixelRatio);contrastMaskKey=key;}
     u.motifContour.value=contrastMask.texture;
    }else{
     if(contrastMask){contrastMask.dispose();contrastMask=undefined;contrastMaskKey='';}
     if(ac)u.motifContour.value=contourMask.texture;
    }
    if(ac&&u.uiBackgroundTuning.value.z===2&&u.acLocalRadius.value>0){
     localMask??=createNearTextMask(renderer);
     const hollow=u.acTextEffect.value===1&&!u.acNeutralEdges.value;
     const filled=u.hasFilledMask.value?u.filledMask.value:null;
     const key=JSON.stringify([mask.uuid,mask.version,filled?.uuid,filled?.version,u.acLocalRadius.value,pixelRatio,hollow,hollow?u.acContourRevision.value:0,u.documentBoldStroke.value]);
     if(key!==localMaskKey){
      localMask.bake(mask,filled,hollow?contourMask.texture:null,u.documentBoldStroke.value,u.acLocalRadius.value*pixelRatio);
      localMaskKey=key;
     }
     u.acLocalMask.value=localMask.texture;
    }else if(localMask){localMask.dispose();localMask=undefined;localMaskKey='';u.acLocalMask.value=null;}
    u.acMode.value=ac?(ac.propagation==='separate'?1:2):0;
    u.halo.value=halo.texture;
    u.acReady.value=false;u.acPreview.value=false;u.acAnchorPreview.value=false;u.acTextEmissionEnabled.value=!!ac&&acTextEmissionEnabled(ac);u.acTextureGlowEnabled.value=!!ac&&acTextureGlowEnabled(ac);u.acPatternAccumulationLimit.value=ac?.patternAccumulationLimit??-1;u.acTextAccumulationLimit.value=ac?.textAccumulationLimit??-1;u.acTextAccumulationScale.value=ac&&u.acTextEmissionEnabled.value?acTextAccumulationScale(ac.spread,ac.distribution,ac.textAccumulationLimit):1;u.acPatternIntensityCoupled.value=ac?.patternIntensityCoupled===true;
    if(ac){
     u.hasGlow.value=u.hasGlow.value&&(u.acTextEmissionEnabled.value||u.acTextureGlowEnabled.value);
     u.acSharp.value=ac.sharp||!u.hasGlow.value;u.acCoreLock.value=ac.coreLock;
     const core=acCoreRadiance(ac);
      u.acCoreGain.value=core.gain;u.acCoreUniform.value=core.uniform;
      u.acGain.value=2**ac.stops;u.acUniformIntensity.value=ac.uniform;u.acHighlight.value=ac.highlight;u.acCap.value=ac.cap;u.acHueOnly.value=ac.sourceMode==='hue';u.acHueShift.value=acHueShift(ac);
     if(u.hasGlow.value){
      acPropagation??=createACGlyphPropagation(renderer,onEmissionReady);
      const fields=acPropagation.update(ac,pixelRatio,fieldRevision,u);
      u.acReady.value=!!fields;u.acPreview.value=!!fields?.levels;
      if(fields?.levels)u.acPreviewLevels.value=fields.levels;
      if(fields?.anchorLevels)u.acAnchorLevels.value=fields.anchorLevels;
      u.halo.value=fields?.anchor??halo.texture;u.acAnchorPreview.value=!!fields?.anchorLevels;
      u.acHalo.value=fields?.halo??null;u.acHaloUniform.value=fields?.uniform??null;
      u.acColor.value=fields?.color??null;u.acColorUniform.value=fields?.colorUniform??null;
     }else if(acPropagation){acPropagation.clear();}
    }else if(acPropagation){acPropagation.dispose();acPropagation=undefined;}
    if(!ac&&composite.uniforms.hasGlow.value){
     if(bakedMaskVersion!==mask.version||bakedSpread!==options.spread||bakedTechnique!==technique){
      const {width,height}=mask.image;
      const haloScale=Math.min(1,1/pixelRatio,Math.sqrt(MAX_SURFACE_PIXELS/(width*height)));
      if(technique==='gaussian'){
       gaussian??=createGaussianTextGlow(renderer);
       gaussian.bake(mask,halo,options.spread,pixelRatio,haloScale);
      }else{
       glow.bakeCoverage(mask,halo,{...options,glow:1},haloScale);
      }
      bakedTechnique=technique;
      bakedMaskVersion=mask.version;bakedSpread=options.spread;
     }
    }
    if(renderer.domElement.width!==viewportWidth||renderer.domElement.height!==viewportHeight)renderer.setSize(viewportWidth,viewportHeight,false);
    glow.renderColor(composite.material);
    presentation.globalCompositeOperation='copy';
    presentation.drawImage(renderer.domElement,0,0);

  },
  dispose(){
   if(!existingOutput)output.remove();
   acPropagation?.dispose();gaussian?.dispose();composite.material.dispose();contourMask.dispose();contrastMask?.dispose();localMask?.dispose();halo.dispose();glow.dispose();coverage.dispose();filledCoverage?.dispose();
   release();
  },
 };
}

export function createDocumentGpuGlow(view:EditorView,frameHost:HTMLElement,refreshLayout:()=>void,canRepaint:()=>boolean){
 const overlay=document.createElement('div'),layer=document.createElement('div');
 const activeAttribute='data-document-color-field-active';
 overlay.className='cm-document-gpu-overlay';
 overlay.setAttribute('aria-hidden','true');
 layer.className='cm-document-gpu-glow';
 layer.hidden=true;
 // A canvas positioned at scrollTop inside the scroller can keep the old scroll extent after reflow.
 overlay.append(layer);
 view.dom.prepend(overlay);
 let surface:ReturnType<typeof createGlyphPaintSurface>|undefined,closed=false,failed=false,visible=false;
 let maskLayout:MaskLayout|undefined,measuredViewportWidth=0,maskRatio=0,drawn:number[]=[],painted=new Set<HTMLElement>(),marksDirty=false;
 let renderedWidth=0,renderedHeight=0;
 let lastPaint:ReturnType<typeof documentGpuGlowPaint>,lastKey='';
 let fields:ReturnType<typeof createDocumentColorFields>|undefined;
 const fixedColor=new THREE.Color();
 const key={};
 function suspend(){
  if(!visible)return;
  visible=false;layer.hidden=true;frameHost.removeAttribute(activeAttribute);
 }
 function invalidateMask(){
  // Raster indices belong to the previous run list, even if the next bake is deferred.
  maskRatio=0;drawn=[];lastKey='';marksDirty=true;
 }
 function fail(){
  failed=true;suspend();
  fields?.dispose();fields=undefined;surface?.dispose();surface=undefined;
 }
 function publishMarks(){
  const next=new Set(drawn.map(index=>maskLayout!.runs[index].element));
  for(const old of painted)if(!next.has(old))old.removeAttribute('data-gpu-glow-glyph');
  for(const element of next)if(!element.hasAttribute('data-gpu-glow-glyph'))element.setAttribute('data-gpu-glow-glyph','');
  painted=next;marksDirty=false;
 }
 function requestPosition(){
  if(closed||failed||!canRepaint())return;
  view.requestMeasure({key,read:()=>{
   const {left,top}=view.contentDOM.getBoundingClientRect();
   return readPosition(view,{left,top});
  },write:position=>{if(!closed&&canRepaint())render(position);}});
 }
 const observer=new MutationObserver(requestPosition);
 observer.observe(frameHost,{attributes:true,attributeFilter:['style','data-scene-text-frame','data-scene-text-centered','data-scene-text-layered']});
 const resizeObserver=new ResizeObserver(()=>{
  const scroller=view.scrollDOM;
  if(closed||failed||scroller.clientWidth===renderedWidth&&scroller.clientHeight===renderedHeight)return;
  suspend();
  refreshLayout();
 });
 resizeObserver.observe(view.scrollDOM);
 const stopCenter=visibleTextCenter.onRepaint(()=>{
  const paint=documentGpuGlowPaint(frameHost);
  if((paint?.palette??paint?.fieldPalette)?.centerImagePixels)requestPosition();
 });
 function render(position?:Position){
  if(closed||failed||!position){suspend();return;}
  const paint=documentGpuGlowPaint(frameHost),palette=paint?.palette??paint?.fieldPalette;
  if(!paint||!palette){suspend();return;}
  const emission=activeUiEmission(palette),v4=emission?.v4,ac=activeACGlow(emission),pad=ac?AC_PAD:PAD;
  const {x,y,width,height,screenX,screenY,layerX,layerY}=position;
  const paintChanged=lastPaint!==paint;
  if(!maskLayout||measuredViewportWidth!==width||!covers(maskLayout,position,pad)){
   suspend();refreshLayout();return;
  }
  if(!maskLayout.runs.length){suspend();return;}
  try{
   surface??=createGlyphPaintSurface(layer,fail,()=>{lastKey='';requestPosition();});
   const {renderer,canvas,composite}=surface;
   composite.documentBoldStroke.value=true;
   fields??=createDocumentColorFields(renderer,frameHost,requestPosition);
   const spread=ac?acActiveSpread(ac):v4?.spread??paint.glowSpread??TEXT_GLOW_SPREAD.initial,sourceGlow=ac&&!paint.fixedGlow?1:v4?.intensity??paint.glow??0;
   const colorFields=fields?.update(!ac&&!(paint.fixedGlow&&paint.glowColor)&&sourceGlow>0?spread:0);
   if(!colorFields){suspend();return;}
   const [frameWidth,frameHeight]=[colorFields.width,colorFields.height];
   if(!(frameWidth>0&&frameHeight>0)){suspend();return;}
   const bounds=colorFields.bounds;
   const sizeX=width+2*pad,sizeY=height+2*pad;
   const rasterArea=maskLayout.width*maskLayout.height;
   const deviceRatio=Math.min(window.devicePixelRatio||1,2);
   const maskLimit=MAX_FIELD_COVERAGE_PIXELS;
   const edgeLimit=Math.min(MAX_SURFACE_EDGE,renderer.capabilities.maxTextureSize);
   const ratio=Math.min(deviceRatio,Math.sqrt(maskLimit/rasterArea),edgeLimit/Math.max(maskLayout.width,maskLayout.height));
   const outputRatio=Math.min(deviceRatio,Math.sqrt(maskLimit/(sizeX*sizeY)),edgeLimit/Math.max(sizeX,sizeY));
   const drawKey=JSON.stringify([x,y,width,height,screenX,screenY,layerX,layerY,frameWidth,frameHeight,bounds,ratio,outputRatio]);
   if(visible&&lastKey===drawKey&&!paintChanged&&!colorFields?.rebuilt){if(marksDirty)publishMarks();return;}
   if(maskRatio!==ratio){
    drawn=surface.rasterize(maskLayout,ratio);
    maskRatio=ratio;
    marksDirty=true;
   }
   if(!drawn.length){suspend();return;}
   const pixelWidth=Math.max(1,Math.round(sizeX*outputRatio)),pixelHeight=Math.max(1,Math.round(sizeY*outputRatio));
   surface.setSize(pixelWidth,pixelHeight);
   layer.style.left=`${layerX}px`;layer.style.top=`${layerY}px`;
   layer.style.width=`${width}px`;layer.style.height=`${height}px`;
   const output=surface.output.style;
   // At native resolution, put the canvas on the browser's physical pixel grid.
   const pixelAligned=Math.abs(outputRatio-window.devicePixelRatio)<.00001;
   const offsetX=pixelAligned?Math.round((screenX-pad)*outputRatio)/outputRatio-(screenX-pad):0;
   const offsetY=pixelAligned?Math.round((screenY-pad)*outputRatio)/outputRatio-(screenY-pad):0;
   const outputWidth=pixelAligned?pixelWidth/outputRatio:sizeX;
   const outputHeight=pixelAligned?pixelHeight/outputRatio:sizeY;
   output.left=`${offsetX-pad}px`;output.top=`${offsetY-pad}px`;
   output.width=`${outputWidth}px`;output.height=`${outputHeight}px`;
   const coordinates=composite;
   coordinates.surface.value.set(screenX+offsetX,screenY+offsetY,outputWidth-2*pad,outputHeight-2*pad);
   coordinates.padding.value.set(pad,pad);
   coordinates.maskBounds.value.set(maskLayout.x-x-offsetX,maskLayout.y-y-offsetY,canvas.width/maskRatio,canvas.height/maskRatio);
   composite.exactCoverage.value=pixelAligned&&Math.abs(maskRatio-outputRatio)<.00001;
   coordinates.backdropSize.value.set(frameWidth,frameHeight);
   if(bounds){
    const viewportWidth=frameWidth,viewportHeight=frameHeight;
    coordinates.motifBounds.value.set(bounds.left*viewportWidth,bounds.top*viewportHeight,
     (bounds.right-bounds.left)*viewportWidth,(bounds.bottom-bounds.top)*viewportHeight);
   }
   else coordinates.motifBounds.value.set(0,0,frameWidth,frameHeight);
   if(paintChanged){
    coordinates.manualFill.value=!!paint.fieldPalette;
    if(paint.fieldPalette&&paint.color){
     fixedColor.setStyle(paint.color,THREE.LinearSRGBColorSpace);
     coordinates.manualFillColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
    }
    coordinates.fixedGlow.value=!!paint.fixedGlow&&!!paint.glowColor;
    if(coordinates.fixedGlow.value){
     fixedColor.setStyle(paint.glowColor!,THREE.LinearSRGBColorSpace);
     coordinates.fixedColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
    }
   }
   {
    const {base,motif,baseGlow,motifGlow}=colorFields;
    composite.baseFill.value=base[motifMapped(palette,'text')?2:0];composite.baseContour.value=base[1];
     composite.unpaledFill.value=base[motifMapped(palette,'textGlow')?2:0];
    [composite.motifFill.value,composite.motifContour.value]=motif??base;
    composite.baseGlow.value=baseGlow;
    composite.motifGlow.value=motifGlow;
    composite.layered.value=!!motif;
    if(paintChanged){
     composite.uiEmission.value=!!emission;
     composite.acPale.value=ac?emission?.paleAmount??0:0;
     composite.acVisibleColorOnly.value=ac?acBWThreshold(emission):0;
     composite.acNeutralThreshold.value=acNeutralThreshold(emission);
     composite.acNeutralEdges.value=!!ac&&acNeutralEdges(emission);
     composite.acTextEffect.value=ac?acTextEffectIndex(emission?.textEffect):0;
      composite.acEdgeContrast.value=ac?acEdgeContrastIndex(emission?.edgeContrast):0;
      composite.acEdgeStrength.value=acEdgeContrastStrength(emission);
     composite.uiV4Mode.value=v4?(v4.outputMode==='compress'?2:1):0;
     composite.uiV4Intensity.value=v4?.intensity??0;
     composite.uiBackgroundTuning.value.set(emission?.backgroundBrightness??1,emission?.backgroundOffset??0,emission?.backgroundMode==='local'?2:Number(emission?.backgroundMode==='highlights'));
      composite.acLocalRadius.value=ac?acNearTextRadius(emission):0;
     composite.glowAboveFill.value=!!palette.glowAboveFill;
      composite.hasContour.value=!emission&&!paint.fieldPalette&&!palette.selectiveContrast;
     composite.shadowOpacity.value=!emission&&palette.selectiveContrast&&!paint.fieldPalette?(palette.selectiveShadow??1):0;
     const layers=textGlowLayers(sourceGlow,spread);
     composite.hasGlow.value=ac?sourceGlow>0&&(spread>0||!ac.sharp):layers.length>0;
     if(v4)composite.glowOpacity.value.set(...v4GlowWeights(sourceGlow,spread));
     else if(layers.length)composite.glowOpacity.value.set(layers[0].opacity,layers[1].opacity,layers[2].opacity);
    }
   }
   surface.render({glow:sourceGlow,spread,pixelRatio:ratio},
    paint.fieldGlowTechnique,ac?acEdgeThickness(emission):pixelContourValue('width',palette.pixelContourTuning),ac,colorFields.baseRevision,acContrastThickness(emission));
   if(marksDirty)publishMarks();
   if(!visible){
    frameHost.setAttribute(activeAttribute,'');
    layer.hidden=false;visible=true;
   }
   renderedWidth=width;renderedHeight=height;
   lastKey=drawKey;lastPaint=paint;
  }catch{fail();}
 }
 return {
  read(layout:PixelLayout){
   const position=failed?undefined:readPosition(view,layout.point);
   const paint=documentGpuGlowPaint(frameHost),ac=activeACGlow(activeUiEmission(paint?.palette??paint?.fieldPalette));
   return position?{position,layout:readMask(position,layout,maskLayout,ac?AC_PAD:PAD)}:undefined;
  },
  update(measured:MeasuredGlow|undefined){
   if(!measured){maskLayout=undefined;invalidateMask();suspend();return;}
   const {position,layout}=measured;
   // CodeMirror can replace viewport spans between its measure read and write.
   if(layout.runs.some(run=>!view.contentDOM.contains(run.element))){
    maskLayout=undefined;invalidateMask();suspend();refreshLayout();return;
   }
   if(!sameGlyphMask(maskLayout,layout))invalidateMask();
   else if(drawn.some(index=>!layout.runs[index].element.hasAttribute('data-gpu-glow-glyph')||
    maskLayout?.runs[index].element!==layout.runs[index].element))marksDirty=true;
   maskLayout=layout;measuredViewportWidth=position.width;
   render(position);
  },
  requestPosition,suspend,
  invalidateMask,
  dispose(){
   closed=true;observer.disconnect();resizeObserver.disconnect();stopCenter();suspend();
   for(const element of painted)element.removeAttribute('data-gpu-glow-glyph');
   fields?.dispose();surface?.dispose();overlay.remove();
  },
 };
}
