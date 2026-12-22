import {deferQuestGpuPaint} from '../ui/questGpuQueue.ts';
import {questWorkStart,questWorkEnd} from '../ui/questTiming.ts';
import {acSourceTuning,acMaterialUniforms,acCoupledGlowRGB,type ACSourceTuning} from '../properties/acSourceInk.ts';
import type {InkLeaf} from '../scene/autoColorChannels.ts';
import {effectiveMotifGlow,effectivePaintTuning,effectiveInkMaterial,effectiveContourWidth,DEFAULT_PAINT_TUNING} from '../scene/imageV2Settings.ts';
import {acHueShift} from '../properties/uiEmission.ts';
import {acTextAccumulationScale} from '../scene/uiEmissionPropagationMath.mjs';
import {createNearTextMask} from './nearTextMask.ts';
import {createGlyphRegionContrast} from './glyphRegionContrast.ts';
import {acEdgeContrastIndex,acEdgeContrastStrength,coreColorGaps} from '../properties/uiEdgeContrast.ts';
import {createACGlyphPropagation} from './uiEmissionPropagation.ts';
import {activeUiEmission,AC_GLOW_MAX_SPREAD,acTextEffectIndex,acEdgeThickness,acContrastThickness,acNeutralEdges,acBlackOnly,acBWThreshold,acNeutralThreshold,acNearTextRadius,acCoreMode,acCoreRadiance,acCoreHighlight,acTextEmissionEnabled,acTextureGlowEnabled,acActiveSpread,resolveUiEmissionBackground,type ACGlowSettings,type ActiveUiEmission} from '../properties/uiEmission.ts';
import {acquireSpatialRenderer} from '../ui/spatialRenderer.ts';
import {createSpatialCoverageMask} from './spatialCoverageMask.ts';
import type {EditorView} from '@codemirror/view';
import * as THREE from 'three';
import {TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {createDocumentColorFields} from '../scene/documentWallpaper.ts';
import {createMipmapTextGlow,mipmapGlowPadding} from '../scene/mipmapTextGlow.ts';
import {documentGpuGlowPaint} from '../ui/palettePaint.ts';
import type {PixelLayout} from './imagePixelPresentation.ts';
import {visibleTextCenter} from './visibleTextCenter.ts';
import {createDocumentColorComposite,createDocumentContour,documentContourBoldWeight} from './documentColorComposite.ts';
import {documentFontScale} from '../properties/visual.ts';
import {textSlices} from './textSlices.ts';
import {CONTOUR_EMBOLDEN_STROKE_EM,MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';

const PAD=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const AC_PAD=Math.max(PAD,AC_GLOW_MAX_SPREAD+2);
const SCROLL_MARGIN=128;
const MAX_SURFACE_EDGE=4096;
const MAX_FIELD_COVERAGE_PIXELS=4_194_304;

type Bounds={x:number;y:number;width:number;height:number};
type Position=Bounds&{screenX:number;screenY:number;layerX:number;layerY:number};
export type GlyphRun=Bounds&{element:HTMLElement;first:boolean;stroke:number;contourStroke:number;strokeOpacity:number;contourBoldWeight:number;fontSize:number;text:string;font:string;direction:'ltr'|'rtl';kerning:CanvasFontKerning;letterSpacing:string;wordSpacing:string};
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
  contourBoldWeight:documentContourBoldWeight(contourWeight,documentBold?strokeOpacity*.5:strokeOpacity),fontSize:parseFloat(style.fontSize),
  x:local(rect.left-left),y:local(rect.top-top),width:rect.width,height:rect.height,
  font:`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
  direction:style.direction==='rtl'?'rtl':'ltr',kerning:style.fontKerning as CanvasFontKerning,
  letterSpacing:style.letterSpacing==='normal'?'0px':style.letterSpacing,wordSpacing:style.wordSpacing==='normal'?'0px':style.wordSpacing};
}
export function sameGlyphMask(a:MaskLayout|undefined,b:MaskLayout){
 return a?.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&a.runs.length===b.runs.length&&a.runs.every((old,i)=>{
  const next=b.runs[i];
  return old.first===next.first&&old.stroke===next.stroke&&old.contourStroke===next.contourStroke&&old.strokeOpacity===next.strokeOpacity&&old.contourBoldWeight===next.contourBoldWeight&&old.fontSize===next.fontSize&&old.text===next.text&&old.font===next.font&&old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height&&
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
export function configureACSurface(u:ReturnType<typeof createDocumentColorComposite>['uniforms'],emission?:ActiveUiEmission,ac?:ACGlowSettings,tuning=DEFAULT_PAINT_TUNING){
 u.acRawSource.value=false;u.acFillIndependent.value=false;u.acCoreSaturationConditional.value=false;
 u.acTextColorLimit.value.set(-1,1);
 u.acPaintBrightness.value=tuning.brightness;u.acPaintOpacity.value=1-tuning.transparency;
 u.acPale.value=ac?emission?.paleAmount??0:0;
 u.acVisibleColorOnly.value=ac?acBWThreshold(emission):0;
 u.acNeutralThreshold.value=acNeutralThreshold(emission);
 u.acNeutralEdges.value=!!ac&&acNeutralEdges(emission);
 u.acNeutralBlackOnly.value=!!ac&&acBlackOnly(emission);
 u.acNeutralNoGlow.value=!!ac&&!!emission?.neutralNoGlow;
 u.acGlowBWCutoff.value=ac?.neutralFilter?.cutoff??-1;u.acGlowBlackOnly.value=ac?.neutralFilter?.blackOnly??false;
 u.acEdgeExcludeBW.value=!!ac&&!!emission?.edgeExcludeBW;
 u.acTextEffect.value=ac?acTextEffectIndex(emission?.textEffect):0;
 u.acEdgeContrast.value=ac?acEdgeContrastIndex(emission?.edgeContrast):0;
 u.acEdgeStrength.value=acEdgeContrastStrength(emission);
 u.acCoreOffsets.value.set(...(ac?coreColorGaps(emission):[0,0] as const));
 const background=emission&&resolveUiEmissionBackground(emission),local=background?.nearTextBrightness??1;
 u.uiBackgroundTuning.value.set(background?.backgroundBrightness??1,local,local<1?2:0);
 u.acLocalRadius.value=ac?acNearTextRadius(emission):0;
}

function setSourceMaterial(vector:THREE.Vector4,tuning:ACSourceTuning){vector.set(tuning.fillGain,tuning.fillOffset,tuning.saturation,tuning.bwCutoff);}
/** Glyph consumers sample raw AC/M colors; emission still inherits its legacy source response.
 * Source tuning does not alter shape or require a separately transformed texture. */
export function configureGlyphMaterials(u:ReturnType<typeof createDocumentColorComposite>['uniforms'],palette:Parameters<typeof effectivePaintTuning>[0],leaf:InkLeaf,automatic=true){
 const tuning=effectiveInkMaterial(palette,leaf),emission=activeUiEmission(palette);
 const limit=automatic&&leaf==='text'?tuning.textColorLimit:undefined;
 u.acTextColorLimit.value.set(limit?.enabled?limit.saturation:-1,limit?.brightness??1);
 u.acCoreSaturationConditional.value=automatic&&!!(tuning.edgeSaturationGapConditional||tuning.adaptiveContrastRestore);
 u.acRegionThreshold.value=tuning.adaptiveContrastThreshold??.5;
 u.acRegionRestore.value=automatic&&!!tuning.adaptiveContrastRestore;
 u.acRawSource.value=true;
 setSourceMaterial(u.acEmissionMaterial.value,acSourceTuning(emission));
 setSourceMaterial(u.acFillMaterial.value,tuning);
 const fillMaterial=acMaterialUniforms(tuning,tuning);
 u.acFillColor.value.set(...fillMaterial.color);u.acFillHasColor.value=automatic&&fillMaterial.hasColor;
 u.acFillBlackOnly.value=tuning.neutralBlackOnly;
 u.acFillIndependent.value=automatic&&!!effectivePaintTuning(palette,leaf).material;
 if(automatic){
  u.acPale.value=tuning.paleAmount;
  u.acCoreOffsets.value.set(u.acRegionRestore.value?0:tuning.edgeSaturationGap,tuning.edgeHueGap);
  u.acEdgeExcludeBW.value=tuning.edgeExcludeBW;
 }
}
/** Configure the edge-scoped Text material variant; geometry remains the base Text glyph. */
export function configureTextEdge(u:ReturnType<typeof createDocumentColorComposite>['uniforms'],palette:Parameters<typeof effectivePaintTuning>[0],active:boolean){
 const tuning=effectivePaintTuning(palette,'textContour');
 u.acTextEdge.value=active&&tuning.transparency<1;
 u.acTextEdgeWidth.value=effectiveContourWidth(palette);
 u.acTextEdgeTuning.value.set(tuning.brightness,1-tuning.transparency);
 const material=effectiveInkMaterial(palette,'textContour');
 setSourceMaterial(u.acTextEdgeMaterial.value,material);
 const edgeMaterial=acMaterialUniforms(material,material);
 u.acTextEdgeColor.value.set(...edgeMaterial.color);u.acTextEdgeHasColor.value=edgeMaterial.hasColor;
 u.acTextEdgeBlackOnly.value=material.neutralBlackOnly;u.acTextEdgePale.value=material.paleAmount;
 u.acTextEdgeOffsets.value.set(material.edgeSaturationGap,material.edgeHueGap);u.acTextEdgeExcludeBW.value=material.edgeExcludeBW;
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
 let localMask:ReturnType<typeof createNearTextMask>|undefined,localMaskKey='';
 let acPropagation:ReturnType<typeof createACGlyphPropagation>|undefined;
 let regionContrast:ReturnType<typeof createGlyphRegionContrast>|undefined;
 let bakedContourVersion=-1,bakedContourWidth=0,bakedContourRatio=0;
 let viewportWidth=0,viewportHeight=0;
 function uploadCoverage(){
  regionContrast?.dispose();regionContrast=undefined;
  const next=coverage.upload();
  if(next!==mask){mask=next;composite.uniforms.mask.value=mask;bakedContourVersion=-1;}
 }
 return {renderer,canvas,output,composite:composite.uniforms,
  rasterizeCoverage(draw:(canvas:HTMLCanvasElement)=>void){
   filledCoverage?.dispose();filledCoverage=undefined;filledCanvas=undefined;
   composite.uniforms.filledMask.value=null;composite.uniforms.hasFilledMask.value=false;
   draw(canvas);uploadCoverage();
  },
  rasterize(layout:MaskLayout,ratio:number,appendCoverage?:(canvas:HTMLCanvasElement)=>void){
   if(layout.runs.some(run=>run.stroke>0)){
    filledCanvas??=document.createElement('canvas');
    filledCoverage??=createSpatialCoverageMask(filledCanvas);
   }else if(filledCoverage){
    filledCoverage.dispose();filledCoverage=undefined;filledCanvas=undefined;
   }
   const drawn=rasterDocumentGlyphMask(canvas,layout,ratio,filledCanvas);
   if(appendCoverage){
    appendCoverage(canvas);
    if(filledCanvas)appendCoverage(filledCanvas);
   }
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
  render(pixelRatio:number,ac:ACGlowSettings,fieldRevision:number,contourWidth:number,contrastWidth=contourWidth,textFontScale=1){
    if(ac){composite.uniforms.acEdgeRadius.value=contourWidth*pixelRatio;composite.uniforms.acContrastRadius.value=contrastWidth*pixelRatio;}
    const u=composite.uniforms,legacy=!!ac&&u.acTextEffect.value===1,edge=!!ac&&u.acTextEdge.value;
    const edgeWidth=u.acTextEdgeWidth.value;
    // Only the independent B/W contour needs the cached erosion mask.
    if(legacy&&(bakedContourVersion!==mask.version||bakedContourWidth!==contourWidth||bakedContourRatio!==pixelRatio)){
     contourMask.bake(mask,contourWidth,pixelRatio);
     u.acContourRevision.value++;
     bakedContourVersion=mask.version;
     bakedContourWidth=contourWidth;
     bakedContourRatio=pixelRatio;
    }
    // Text Edge samples the original glyph mask directly. Slider and font changes
    // only update this radius uniform; no mask bake or extra render pass.
    u.acTextEdgeRadius.value=edge?edgeWidth*textFontScale*pixelRatio:0;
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
    const colorLimit=ac?.colorLimit;
    u.acGlowColorLimit.value.set(colorLimit?.enabled?colorLimit.saturation:-1,colorLimit?.brightness??1);
    u.halo.value=halo.texture;
    u.acReady.value=false;u.acPreview.value=false;u.acAnchorPreview.value=false;u.acTextEmissionEnabled.value=!!ac&&acTextEmissionEnabled(ac);u.acTextureGlowEnabled.value=!!ac&&acTextureGlowEnabled(ac);u.acPatternAccumulationLimit.value=ac?.patternAccumulationLimit??-1;u.acTextAccumulationLimit.value=ac?.textAccumulationLimit??-1;u.acTextAccumulationScale.value=ac&&u.acTextEmissionEnabled.value?acTextAccumulationScale(ac.spread,ac.distribution,ac.textAccumulationLimit):1;u.acPatternIntensityCoupled.value=ac?.patternIntensityCoupled===true;
    if(ac){
     u.hasGlow.value=u.hasGlow.value&&(u.acTextEmissionEnabled.value||u.acTextureGlowEnabled.value);
     u.acSharp.value=ac.sharp||!u.hasGlow.value;u.acCoreLock.value=ac.coreLock;
     const core=acCoreRadiance(ac);
      u.acCoreGain.value=core.gain;u.acCoreUniform.value=core.uniform;u.acCoreHighlight.value=acCoreHighlight(ac);
      u.acGain.value=2**ac.stops;u.acUniformIntensity.value=ac.uniform;u.acHighlight.value=ac.highlight;u.acCap.value=ac.cap;u.acHueOnly.value=ac.sourceMode==='hue';u.acHueShift.value=acHueShift(ac);
     if(u.hasGlow.value){
      acPropagation??=createACGlyphPropagation(renderer,onEmissionReady);
      const propagationStarted=questWorkStart(),fields=acPropagation.update(ac,pixelRatio,fieldRevision,u);questWorkEnd('Doc propagation',propagationStarted);
      u.acReady.value=!!fields;u.acPreview.value=!!fields?.levels;
      if(fields?.levels)u.acPreviewLevels.value=fields.levels;
      if(fields?.anchorLevels)u.acAnchorLevels.value=fields.anchorLevels;
      u.halo.value=fields?.anchor??halo.texture;u.acAnchorPreview.value=!!fields?.anchorLevels;
      u.acHalo.value=fields?.halo??null;u.acHaloUniform.value=fields?.uniform??null;
      u.acColor.value=fields?.color??null;u.acColorUniform.value=fields?.colorUniform??null;
     }else if(acPropagation){acPropagation.clear();}
    }else if(acPropagation){acPropagation.dispose();acPropagation=undefined;}
    if(renderer.domElement.width!==viewportWidth||renderer.domElement.height!==viewportHeight)renderer.setSize(viewportWidth,viewportHeight,false);
    u.acRegionReady.value=false;
    u.acRegionLabels.value=null;u.acRegionRanges.value=null;u.acRegionBoundaries.value=null;u.acRegionCorrections.value=null;
    if(ac&&u.acReady.value&&u.hasGlow.value&&u.acTextEmissionEnabled.value&&u.acSharp.value&&u.acCoreSaturationConditional.value&&(u.acRegionRestore.value||u.acCoreOffsets.value.x!==0)){
     const regionStarted=questWorkStart();regionContrast??=createGlyphRegionContrast(canvas,filledCanvas,u.documentBoldStroke.value,renderer.capabilities.maxTextureSize);questWorkEnd('Doc regions',regionStarted);
     if(regionContrast.count){
      u.acRegionLabels.value=regionContrast.labels;u.acRegionRanges.value=regionContrast.ranges;u.acRegionBoundaries.value=regionContrast.boundaries;
      u.acRegionPass.value=true;
      try{glow.renderColor(composite.material,regionContrast.target);}finally{u.acRegionPass.value=false;}
      u.acRegionCorrections.value=regionContrast.target.texture;u.acRegionReady.value=true;
     }
    }
    const copyStarted=questWorkStart();
    glow.renderColor(composite.material);
    presentation.globalCompositeOperation='copy';
    presentation.drawImage(renderer.domElement,0,0);
    questWorkEnd('Doc GPU output',copyStarted);

  },
  dispose(){
   if(!existingOutput)output.remove();
   regionContrast?.dispose();acPropagation?.dispose();composite.material.dispose();contourMask.dispose();localMask?.dispose();halo.dispose();glow.dispose();coverage.dispose();filledCoverage?.dispose();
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
  const started=questWorkStart();try{
  if(closed||failed||!position){suspend();return;}
  if(deferQuestGpuPaint(requestPosition))return;
  const paint=documentGpuGlowPaint(frameHost),palette=paint?.palette??paint?.fieldPalette;
  if(!paint||!palette){suspend();return;}
  const emission=activeUiEmission(palette),ac=effectiveMotifGlow(palette,'textGlow',!paint.fixedGlow),pad=AC_PAD;
  if(!ac){suspend();return;}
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
   fields??=createDocumentColorFields(renderer,frameHost,requestPosition,false,true);
   const spread=acActiveSpread(ac),sourceGlow=paint.fixedGlow?paint.glow??0:1;
   const fieldStarted=questWorkStart(),colorFields=fields?.update();questWorkEnd('Doc fields',fieldStarted);
   if(!colorFields){suspend();return;}
   const [frameWidth,frameHeight]=[colorFields.width,colorFields.height];
   if(!(frameWidth>0&&frameHeight>0)){suspend();return;}
   const sizeX=width+2*pad,sizeY=height+2*pad;
   const rasterArea=maskLayout.width*maskLayout.height;
   const deviceRatio=Math.min(window.devicePixelRatio||1,2);
   const maskLimit=MAX_FIELD_COVERAGE_PIXELS;
   const edgeLimit=Math.min(MAX_SURFACE_EDGE,renderer.capabilities.maxTextureSize);
   const ratio=Math.min(deviceRatio,Math.sqrt(maskLimit/rasterArea),edgeLimit/Math.max(maskLayout.width,maskLayout.height));
   const outputRatio=Math.min(deviceRatio,Math.sqrt(maskLimit/(sizeX*sizeY)),edgeLimit/Math.max(sizeX,sizeY));
   const drawKey=JSON.stringify([x,y,width,height,screenX,screenY,layerX,layerY,frameWidth,frameHeight,ratio,outputRatio]);
   if(visible&&lastKey===drawKey&&!paintChanged&&!colorFields?.rebuilt){if(marksDirty)publishMarks();return;}
   if(maskRatio!==ratio){
    const rasterStarted=questWorkStart();drawn=surface.rasterize(maskLayout,ratio);questWorkEnd('Doc raster',rasterStarted);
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
   if(paintChanged){
    coordinates.manualFill.value=!!paint.fieldPalette;
    if(paint.fieldPalette&&paint.color){
     fixedColor.setStyle(paint.color,THREE.LinearSRGBColorSpace);
     coordinates.manualFillColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
    }
    coordinates.fixedGlow.value=!!paint.fixedGlow&&!!paint.glowColor;
    if(coordinates.fixedGlow.value){
     fixedColor.setStyle(paint.glowColor!,THREE.LinearSRGBColorSpace);
     if(acCoreMode(ac)==='coupled'&&palette){
      const raw=[fixedColor.r,fixedColor.g,fixedColor.b];
      const ink=acCoupledGlowRGB(raw,effectiveInkMaterial(palette,'text'));
      fixedColor.setRGB(ink[0],ink[1],ink[2],THREE.LinearSRGBColorSpace);
     }
     coordinates.fixedColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
    }
   }
   {
    const {base}=colorFields;
    composite.baseFill.value=paint.patternSource?base[0]:base[1];
    composite.baseContour.value=paint.patternContourSource?base[0]:base[1];
    composite.emissionFill.value=paint.patternGlowSource?base[0]:base[1];
    if(paintChanged){configureACSurface(composite,emission,ac,effectivePaintTuning(palette,'text',!paint.fieldPalette));configureGlyphMaterials(composite,palette,'text',!paint.fieldPalette);}
    configureTextEdge(composite,palette,!!paint.textContour);
    composite.hasGlow.value=sourceGlow>0&&(spread>0||!ac.sharp);
   }
   const textScale=documentFontScale(parseFloat(getComputedStyle(frameHost).fontSize));
   surface.render(ratio,ac,colorFields.baseRevision,acEdgeThickness(emission),acContrastThickness(emission),textScale);
   if(marksDirty)publishMarks();
   if(!visible){
    frameHost.setAttribute(activeAttribute,'');
    layer.hidden=false;visible=true;
   }
   renderedWidth=width;renderedHeight=height;
   lastKey=drawKey;lastPaint=paint;
  }catch{fail();}
  }finally{questWorkEnd('Doc repaint',started);}
 }
 return {
  read(layout:PixelLayout){
   const position=failed?undefined:readPosition(view,layout.point);
   return position?{position,layout:readMask(position,layout,maskLayout,AC_PAD)}:undefined;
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
