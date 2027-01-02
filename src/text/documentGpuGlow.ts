import {acSourceTuning,acMaterialUniforms,acCoupledGlowRGB,type ACSourceTuning} from '../properties/acSourceInk.ts';
import type {InkLeaf} from '../scene/autoColorChannels.ts';
import {effectiveMotifGlow,effectivePaintTuning,effectiveInkMaterial,effectiveContourWidth,DEFAULT_PAINT_TUNING} from '../scene/imageV2Settings.ts';
import {acHueShift,acRawHueStrength} from '../properties/uiEmission.ts';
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
import {fillBoxCoverage} from './spatialGeometryBatch.ts';
import type {PixelLayout,DocumentPaintShape} from './imagePixelPresentation.ts';
import {visibleTextCenter} from './visibleTextCenter.ts';
import {createDocumentColorComposite,createDocumentContour,documentContourBoldWeight} from './documentColorComposite.ts';
import {documentFontScale} from '../properties/visual.ts';
import {textSlices} from './textSlices.ts';
import {CONTOUR_EMBOLDEN_STROKE_EM,MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY,uiBoldStroke} from '../properties/embolden.ts';

import {glyphMaskCovers,glyphMaskWindow,glyphRasterRatio,type GlyphBounds} from './glyphRasterLayout.ts';

const PAD=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const AC_PAD=Math.max(PAD,AC_GLOW_MAX_SPREAD+2);


/** Shared physical-pixel presentation for document and UI glyph surfaces. */
export function glyphPixelPresentation(x:number,y:number,width:number,height:number,ratio:number,maskRatio:number){
 const pixelWidth=Math.max(1,Math.round(width*ratio)),pixelHeight=Math.max(1,Math.round(height*ratio));
 const aligned=Math.abs(ratio-window.devicePixelRatio)<.00001;
 const offsetX=aligned?Math.round(x*ratio)/ratio-x:0;
 const offsetY=aligned?Math.round(y*ratio)/ratio-y:0;
 return {pixelWidth,pixelHeight,offsetX,offsetY,outputWidth:aligned?pixelWidth/ratio:width,outputHeight:aligned?pixelHeight/ratio:height,exactCoverage:aligned&&Math.abs(maskRatio-ratio)<.00001};
}

type Bounds=GlyphBounds;
type Position=Bounds&{screenX:number;screenY:number;layerX:number;layerY:number};
export type GlyphRun=Bounds&{element:HTMLElement;first:boolean;inkStroke?:boolean;stroke:number;contourStroke:number;strokeOpacity:number;contourBoldWeight:number;fontSize:number;text:string;font:string;direction:'ltr'|'rtl';kerning:CanvasFontKerning;letterSpacing:string;wordSpacing:string};
type PaintShape=DocumentPaintShape;
type PaintVector={owner:HTMLElement;d:string;a:number;b:number;c:number;dY:number;e:number;f:number;x:number;y:number;width:number;height:number};
export type MaskLayout=Bounds&{runs:GlyphRun[];shapes?:PaintShape[];vectors?:PaintVector[]};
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
function readMask(position:Position,layout:PixelLayout,previous:MaskLayout|undefined,pad:number):MaskLayout{
 const window=glyphMaskWindow(position,pad,globalThis.devicePixelRatio||1);
 const keep=previous&&glyphMaskCovers(previous,position,pad)&&previous.width<=window.width&&previous.height<=window.height?previous:undefined;
 const {x,y,width,height}=keep??window;
 const runs:GlyphRun[]=[];
 const local=(value:number)=>Math.round(value*64)/64;
 for(const run of layout.runs){
  const left=local(-run.x),top=local(-run.y),{element}=run;
  if(left+run.width<x||left>x+width||top+run.height<y||top>y+height)continue;
  // MathML token bounds can include operator spacing and math layout metrics.
  // Measure their actual text range rather than assuming an ordinary HTML run.
  const mathToken=element.namespaceURI==='http://www.w3.org/1998/Math/MathML';
  const simple=!mathToken&&!run.wrapped&&element.childNodes.length===1&&element.firstChild?.nodeType===Node.TEXT_NODE;
  const parts=simple?[{text:element.textContent??'',rect:{left:left+layout.point.left,top:top+layout.point.top,width:run.width,height:run.height},node:element.firstChild!}]:
   textSlices(element);
  const fragments:GlyphRun[]=[];
  let supported=true;
  for(const {text,rect,node} of parts){
   if(!text.trim()||(mathToken&&(!rect.width||!rect.height)))continue;
   const style=getComputedStyle(node.parentElement!);
   const glyph=measureGlyphRun(element,text,rect,style,layout.point.left,layout.point.top,fragments.length===0);
   if(!glyph){supported=false;break;}
   fragments.push(glyph);
  }
  if(supported)runs.push(...fragments);
 }
 const shapes=layout.shapes.filter(shape=>shape.x+shape.width>=x&&shape.x<=x+width&&shape.y+shape.height>=y&&shape.y<=y+height);
 const vectors=(layout.vectors??[]).filter(shape=>shape.x+shape.width>=x&&shape.x<=x+width&&shape.y+shape.height>=y&&shape.y<=y+height);
 return {x,y,width,height,runs,shapes,vectors};
}
export function measureGlyphRun(element:HTMLElement,text:string,rect:Pick<DOMRect,'left'|'top'|'width'|'height'>,
 style:CSSStyleDeclaration,left:number,top:number,first:boolean,uiEmbolden?:number):GlyphRun|undefined{
 if(text.includes('\t')||style.textTransform!=='none'||style.fontVariantCaps!=='normal'||style.fontFeatureSettings!=='normal'||
  style.fontVariationSettings!=='normal')return;
 const stroke=parseFloat(style.webkitTextStrokeWidth)||0;
 const boldOpacity=style.getPropertyValue('--document-run-bold-weight')
  ? Number(style.getPropertyValue('--document-bold-stroke-opacity')):0;
 const documentBold=boldOpacity>0;
 const strokeOpacity=documentBold
  ? boldOpacity
  : stroke>0?Number(style.getPropertyValue('--visual-text-bold-opacity')||1):0;
 const fontSize=parseFloat(style.fontSize);
 // Keep global UI bold in the soft channel, separate from authored document ink.
 const uiBold=!documentBold&&uiEmbolden!==undefined&&uiEmbolden>0&&!stroke?uiBoldStroke(uiEmbolden):undefined;
 const softStroke=documentBold||!!uiBold;
 const opacity=uiBold?uiBold.opacity*MAX_EMBOLDEN_STROKE_OPACITY/MAX_DOCUMENT_BOLD_STROKE_OPACITY:strokeOpacity;
 const contourWeight=documentBold?700:Number(style.fontWeight);
 const local=(value:number)=>Math.round(value*64)/64;
 return {element,first,text,inkStroke:documentBold,stroke:softStroke?0:stroke,strokeOpacity:opacity,
  contourStroke:uiBold?uiBold.widthEm*fontSize:documentBold?stroke:fontSize*CONTOUR_EMBOLDEN_STROKE_EM,
  contourBoldWeight:documentContourBoldWeight(contourWeight,softStroke?opacity*.5:opacity),fontSize,
  x:local(rect.left-left),y:local(rect.top-top),width:rect.width,height:rect.height,
  font:`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
  direction:style.direction==='rtl'?'rtl':'ltr',kerning:style.fontKerning as CanvasFontKerning,
  letterSpacing:style.letterSpacing==='normal'?'0px':style.letterSpacing,wordSpacing:style.wordSpacing==='normal'?'0px':style.wordSpacing};
}
export function sameGlyphMask(a:MaskLayout|undefined,b:MaskLayout){
 return a?.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&(a.shapes??[]).length===(b.shapes??[]).length&&(a.shapes??[]).every((old,i)=>{const next=(b.shapes??[])[i];return old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height&&old.radius===next.radius&&old.border===next.border&&old.dots===next.dots&&old.elements.length===next.elements.length&&old.elements.every((element,index)=>element===next.elements[index]);})&&(a.vectors??[]).length===(b.vectors??[]).length&&(a.vectors??[]).every((old,i)=>{const next=(b.vectors??[])[i];return old.owner===next.owner&&old.d===next.d&&old.a===next.a&&old.b===next.b&&old.c===next.c&&old.dY===next.dY&&old.e===next.e&&old.f===next.f&&old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height;})&&a.runs.length===b.runs.length&&a.runs.every((old,i)=>{
  const next=b.runs[i];
  return old.first===next.first&&old.inkStroke===next.inkStroke&&old.stroke===next.stroke&&old.contourStroke===next.contourStroke&&old.strokeOpacity===next.strokeOpacity&&old.contourBoldWeight===next.contourBoldWeight&&old.fontSize===next.fontSize&&old.text===next.text&&old.font===next.font&&old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height&&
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
    // Authored bold expands the same red coverage used by hollow AC and filled text.
    ctx.strokeStyle=run.inkStroke?'#f00':'#00f';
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
    // A custom hard stroke elsewhere in this batch must not erase the
    // canonical soft fill of an ordinary text run.
    if(!run.stroke&&run.strokeOpacity>0){
     filled.globalAlpha=run.inkStroke?run.strokeOpacity:Math.min(run.strokeOpacity,MAX_EMBOLDEN_STROKE_OPACITY)*MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY;
     filled.lineWidth=run.contourStroke;filled.strokeText(run.text,x,y);filled.globalAlpha=1;
    }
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
 // Table borders are CSS geometry rather than text. Rasterize their measured
 // rectangles into the same coverage channels so AC glow, contour and edge
 // contrast treat grid lines exactly like enrolled document ink.
 ctx.fillStyle='#f00';
 for(const shape of layout.shapes??[]){
  const x=shape.x-layout.x,y=shape.y-layout.y;
  const {width,height,radius,border=0}=shape;
  if(shape.dots){
   const count=Math.max(1,Math.floor(width/(height*1.8))),step=width/count;
   for(const painter of painters){
    painter.beginPath();
    for(let i=0;i<count;i++){
     const cx=x+(i+.5)*step,cy=y+height/2;
     painter.moveTo(cx+height/2,cy);painter.arc(cx,cy,height/2,0,Math.PI*2);
    }
    painter.fill();
   }
  }else if(radius!==undefined){
   const box={width,height,border,radii:[radius,radius,radius,radius]};
   for(const painter of painters)fillBoxCoverage(painter,box,x,y,border>0);
  }else for(const painter of painters)painter.fillRect(x,y,width,height);
 }
 for(const vector of layout.vectors??[]){
  const path=new Path2D(vector.d);
  for(const painter of painters){
   painter.save();
   painter.setTransform(ratio*vector.a,ratio*vector.b,ratio*vector.c,ratio*vector.dY,
    ratio*(vector.e-layout.x),ratio*(vector.f-layout.y));
   painter.fillStyle=painter===ctx?'#f00':'#fff';
   painter.fill(path);
   painter.restore();
  }
 }
 return drawn;
}
/** Resolve fixed glyph emission identically for UI and document paint. */
export function configureFixedGlyphGlow(u:ReturnType<typeof createDocumentColorComposite>['uniforms'],color:THREE.Color,source:string,palette:Parameters<typeof effectivePaintTuning>[0],ac:ACGlowSettings,leaf:InkLeaf='text'){
 color.setStyle(source,THREE.LinearSRGBColorSpace);
 if(acCoreMode(ac)==='coupled'&&palette){
  const ink=acCoupledGlowRGB([color.r,color.g,color.b],effectiveInkMaterial(palette,leaf));
  color.setRGB(ink[0],ink[1],ink[2],THREE.LinearSRGBColorSpace);
 }
 u.fixedColor.value.set(color.r,color.g,color.b);
}

export function glyphGlowActive(strength:number,ac:ACGlowSettings){
 return strength>0&&(acActiveSpread(ac)>0||!ac.sharp);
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
/** Text always uses the document's ordinary/pattern source routing. */
export function configureGlyphFields(u:ReturnType<typeof createDocumentColorComposite>['uniforms'],base:readonly THREE.Texture[],
 patternFill:boolean,patternContour:boolean,patternGlow:boolean){
 u.baseFill.value=base[patternFill?0:1];
 u.baseContour.value=base[patternContour?0:1];
 u.emissionFill.value=base[patternGlow?0:1];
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
 // Canonical soft text coverage; icon-only consumers can opt out.
 composite.uniforms.documentBoldStroke.value=true;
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
     contourMask.bake(mask,contourWidth,pixelRatio,!u.clipWindowGlow.value);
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
     u.acSharp.value=ac.sharp||!u.hasGlow.value;u.acCoreLock.value=ac.coreLock;u.acProtectedEdge.value=!!ac.coreProtected;
     const core=acCoreRadiance(ac);
      u.acCoreGain.value=core.gain;u.acCoreUniform.value=core.uniform;u.acCoreHighlight.value=acCoreHighlight(ac);
      u.acGain.value=2**ac.stops;u.acUniformIntensity.value=ac.uniform;u.acHighlight.value=ac.highlight;u.acCap.value=ac.cap;u.acHueOnly.value=acRawHueStrength(ac);u.acHueShift.value=acHueShift(ac);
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
    if(renderer.domElement.width!==viewportWidth||renderer.domElement.height!==viewportHeight)renderer.setSize(viewportWidth,viewportHeight,false);
    u.acRegionReady.value=false;
    u.acRegionLabels.value=null;u.acRegionRanges.value=null;u.acRegionBoundaries.value=null;u.acRegionCorrections.value=null;
    if(ac&&u.acReady.value&&u.hasGlow.value&&u.acTextEmissionEnabled.value&&u.acSharp.value&&u.acCoreSaturationConditional.value&&(u.acRegionRestore.value||u.acCoreOffsets.value.x!==0)){
     regionContrast??=createGlyphRegionContrast(canvas,filledCanvas,u.documentBoldStroke.value,renderer.capabilities.maxTextureSize);
     if(regionContrast.count){
      u.acRegionLabels.value=regionContrast.labels;u.acRegionRanges.value=regionContrast.ranges;u.acRegionBoundaries.value=regionContrast.boundaries;
      u.acRegionPass.value=true;
      try{glow.renderColor(composite.material,regionContrast.target);}finally{u.acRegionPass.value=false;}
      u.acRegionCorrections.value=regionContrast.target.texture;u.acRegionReady.value=true;
     }
    }
    glow.renderColor(composite.material);
    presentation.globalCompositeOperation='copy';
    presentation.drawImage(renderer.domElement,0,0);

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
  const borders=new Set([...(maskLayout!.shapes??[]).flatMap(shape=>shape.elements),...(maskLayout!.vectors??[]).map(shape=>shape.owner)]);
  const next=new Set([...drawn.map(index=>maskLayout!.runs[index].element),...borders]);
  for(const old of painted)if(!next.has(old)){old.removeAttribute('data-gpu-glow-glyph');old.removeAttribute('data-gpu-glow-border');}
  for(const element of next){
   if(borders.has(element)){element.removeAttribute('data-gpu-glow-glyph');if(!element.hasAttribute('data-gpu-glow-border'))element.setAttribute('data-gpu-glow-border','');}
   else{element.removeAttribute('data-gpu-glow-border');if(!element.hasAttribute('data-gpu-glow-glyph'))element.setAttribute('data-gpu-glow-glyph','');}
  }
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
  const emission=activeUiEmission(palette),ac=effectiveMotifGlow(palette,'textGlow',!paint.fixedGlow),pad=AC_PAD;
  if(!ac){suspend();return;}
  const {x,y,width,height,screenX,screenY,layerX,layerY}=position;
  const paintChanged=lastPaint!==paint;
  if(!maskLayout||measuredViewportWidth!==width||!glyphMaskCovers(maskLayout,position,pad)){
   suspend();refreshLayout();return;
  }
  const geometry=maskLayout.shapes?.length||maskLayout.vectors?.length;
  if(!maskLayout.runs.length&&!geometry){suspend();return;}
  try{
   surface??=createGlyphPaintSurface(layer,fail,()=>{lastKey='';requestPosition();});
   const {renderer,canvas,composite}=surface;
   fields??=createDocumentColorFields(renderer,frameHost,requestPosition,false,true);
   const sourceGlow=paint.fixedGlow?paint.glow??0:1;
   const colorFields=fields?.update();
   if(!colorFields){suspend();return;}
   const [frameWidth,frameHeight]=[colorFields.width,colorFields.height];
   if(!(frameWidth>0&&frameHeight>0)){suspend();return;}
   const sizeX=width+2*pad,sizeY=height+2*pad;
   const deviceRatio=window.devicePixelRatio||1,edgeLimit=renderer.capabilities.maxTextureSize;
   const ratio=glyphRasterRatio(maskLayout,deviceRatio,edgeLimit);
   const outputRatio=glyphRasterRatio({width:sizeX,height:sizeY},deviceRatio,edgeLimit);
   const drawKey=JSON.stringify([x,y,width,height,screenX,screenY,layerX,layerY,frameWidth,frameHeight,ratio,outputRatio]);
   if(visible&&lastKey===drawKey&&!paintChanged&&!colorFields?.rebuilt){if(marksDirty)publishMarks();return;}
   if(maskRatio!==ratio){
    drawn=surface.rasterize(maskLayout,ratio);
    maskRatio=ratio;
    marksDirty=true;
   }
   if(!drawn.length&&!geometry){suspend();return;}
   const {pixelWidth,pixelHeight,offsetX,offsetY,outputWidth,outputHeight,exactCoverage}=glyphPixelPresentation(screenX-pad,screenY-pad,sizeX,sizeY,outputRatio,maskRatio);
   surface.setSize(pixelWidth,pixelHeight);
   layer.style.left=`${layerX}px`;layer.style.top=`${layerY}px`;
   layer.style.width=`${width}px`;layer.style.height=`${height}px`;
   const output=surface.output.style;
   output.left=`${offsetX-pad}px`;output.top=`${offsetY-pad}px`;
   output.width=`${outputWidth}px`;output.height=`${outputHeight}px`;
   const coordinates=composite;
   coordinates.surface.value.set(screenX+offsetX,screenY+offsetY,outputWidth-2*pad,outputHeight-2*pad);
   coordinates.padding.value.set(pad,pad);
   coordinates.maskBounds.value.set(maskLayout.x-x-offsetX,maskLayout.y-y-offsetY,canvas.width/maskRatio,canvas.height/maskRatio);
   composite.exactCoverage.value=exactCoverage;
   coordinates.backdropSize.value.set(frameWidth,frameHeight);
   if(paintChanged){
    coordinates.manualFill.value=!!paint.fieldPalette;
    if(paint.fieldPalette&&paint.color){
     fixedColor.setStyle(paint.color,THREE.LinearSRGBColorSpace);
     coordinates.manualFillColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
    }
    coordinates.fixedGlow.value=!!paint.fixedGlow&&!!paint.glowColor;
    if(coordinates.fixedGlow.value){
     configureFixedGlyphGlow(coordinates,fixedColor,paint.glowColor!,palette,ac);
    }
   }
   {
    const {base}=colorFields;
    configureGlyphFields(composite,base,!!paint.patternSource,!!paint.patternContourSource,!!paint.patternGlowSource);
    if(paintChanged){configureACSurface(composite,emission,ac,effectivePaintTuning(palette,'text',!paint.fieldPalette));configureGlyphMaterials(composite,palette,'text',!paint.fieldPalette);}
    configureTextEdge(composite,palette,!!paint.textContour);
    composite.hasGlow.value=glyphGlowActive(sourceGlow,ac);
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
   if(layout.runs.some(run=>!view.contentDOM.contains(run.element))||((layout.shapes??[]).some(shape=>shape.elements.some(element=>!view.contentDOM.contains(element)))||(layout.vectors??[]).some(shape=>!view.contentDOM.contains(shape.owner)))){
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
   for(const element of painted){element.removeAttribute('data-gpu-glow-glyph');element.removeAttribute('data-gpu-glow-border');}
   fields?.dispose();surface?.dispose();overlay.remove();
  },
 };
}
