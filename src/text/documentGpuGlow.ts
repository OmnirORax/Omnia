import {createGaussianTextGlow} from '../scene/gaussianTextGlow.ts';
import type {FieldGlowTechnique} from '../properties/textGlow.ts';
import type {EditorView} from '@codemirror/view';
import * as THREE from 'three';
import {decodeImagePixelFillGLSL,IMAGE_PIXEL_FILL_SPLIT} from '../properties/imagePixelContrast.ts';
import {pixelContourUnpackGLSL,pixelContourValue} from '../properties/imagePixelContour.ts';
import {imagePixelDensitySuppression,paletteInk,weightedPaletteRGB,type GpuPixelGlowMode} from '../properties/textPalette.ts';
import {TEXT_EMISSION_THRESHOLD,TEXT_GLOW_SPREAD,textGlowLayers} from '../properties/textGlow.ts';
import {createDocumentColorFields,documentWallpaperBitmaps} from '../scene/documentWallpaper.ts';
import {createMipmapTextGlow,mipmapGlowPadding,mipmapGlowVertex,type MipmapGlowOptions} from '../scene/mipmapTextGlow.ts';
import {documentGpuGlowPaint} from '../ui/palettePaint.ts';
import type {PixelLayout} from './imagePixelPresentation.ts';
import {visibleTextCenter} from './visibleTextCenter.ts';
import {createDocumentColorComposite,createDocumentContour} from './documentColorComposite.ts';
import {textSlices} from './textSlices.ts';
import {MAX_TEXT_CONTOUR_SCALE,textContourScale} from '../properties/embolden.ts';

const PAD=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const SCROLL_MARGIN=128;
const MAX_SURFACE_PIXELS=1_048_576;
const MAX_SURFACE_EDGE=4096;
const MAX_FIELD_COVERAGE_PIXELS=4_194_304;

const glowInkGLSL=`
precision highp float;
precision highp sampler2D;
uniform sampler2D backdrop, motif;
uniform vec4 surface, maskBounds, motifBounds;
uniform vec2 backdropSize,padding;
uniform vec3 fixedColor,flatColor;
uniform float strength,contrast,suppression;
uniform bool fixedGlow,contour,layered;
in vec2 vUv;
out vec4 outColor;
${decodeImagePixelFillGLSL}
${pixelContourUnpackGLSL}
vec2 textureUV(vec2 p){return vec2(p.x,1.0-p.y);}
vec2 panelPosition(){return textureUV(vUv)*(surface.zw+2.0*padding)-padding;}
vec2 glyphUV(vec2 panel){return textureUV((panel-maskBounds.xy)/maskBounds.zw);}
vec4 applyGlowInk(vec2 panel,float coverage){
 if(coverage<=0.0)return vec4(0.0);
 vec3 ink=fixedColor;
 if(!fixedGlow){
  vec2 screen=panel+surface.xy;
  vec3 encoded=texture(backdrop,textureUV(fract(screen/backdropSize))).rgb;
  vec2 motifUV=(screen-motifBounds.xy)/motifBounds.zw;
  if(layered&&all(greaterThanEqual(motifUV,vec2(0.0)))&&all(lessThan(motifUV,vec2(1.0)))){
   vec4 layer=texture(motif,textureUV(motifUV));
   encoded=mix(encoded,layer.rgb,layer.a);
  }
  vec3 raw=encoded;
  if(contour)raw=suppression==1.0?flatColor:unpackFilteredImagePixelContour(encoded,strength,suppression);
  ink=imagePixelGlow(raw,strength);
  if(contour&&contrast>0.0&&imagePixelContourMask(encoded.r)>.5){
   vec3 adjacent=suppression==1.0?flatColor:unpackImagePixelOutline(encoded);
   ink=mix(ink,imagePixelFill(adjacent,strength),contrast);
  }
  coverage*=step(${TEXT_EMISSION_THRESHOLD},max(ink.r,max(ink.g,ink.b)));
 }
 return vec4(ink*coverage,coverage);
}
`;

const emissionFragment=`
${glowInkGLSL}
uniform sampler2D mask;
void main(){
 vec2 panel=panelPosition();
 vec2 glyph=(panel-maskBounds.xy)/maskBounds.zw;
 outColor=vec4(0.0);
 if(any(lessThan(glyph,vec2(0.0)))||any(greaterThanEqual(glyph,vec2(1.0))))return;
 outColor=applyGlowInk(panel,texture(mask,textureUV(glyph)).a);
}
`;

const cachedFragment=`
${glowInkGLSL}
uniform sampler2D halo;
void main(){
 vec2 panel=panelPosition();
 outColor=applyGlowInk(panel,texture(halo,glyphUV(panel)).r);
}
`;

type Bounds={x:number;y:number;width:number;height:number};
type Position=Bounds&{screenX:number;screenY:number;layerX:number;layerY:number};
type GlyphRun=Bounds&{element:HTMLElement;first:boolean;stroke:number;contourScale:number;text:string;font:string;direction:'ltr'|'rtl';kerning:CanvasFontKerning;letterSpacing:string;wordSpacing:string};
type MaskLayout=Bounds&{runs:GlyphRun[]};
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
function covers(mask:Bounds,position:Position){
 return position.x-PAD>=mask.x&&position.y-PAD>=mask.y&&
  position.x+position.width+PAD<=mask.x+mask.width&&position.y+position.height+PAD<=mask.y+mask.height;
}
function fieldMaskMargin(position:Position){
 const ratio=Math.min(window.devicePixelRatio||1,2);
 const width=position.width+2*PAD,height=position.height+2*PAD;
 const pixelBudget=MAX_FIELD_COVERAGE_PIXELS/(ratio*ratio);
 // Reduce overscan before reducing the resolution of visible text.
 const areaRoom=(Math.sqrt((width-height)**2+4*pixelBudget)-width-height)/2;
 const edgeRoom=MAX_SURFACE_EDGE/ratio-Math.max(width,height);
 return Math.max(1,Math.min(SCROLL_MARGIN,Math.floor(Math.min(areaRoom,edgeRoom)/3)));
}
function readMask(position:Position,layout:PixelLayout,field:boolean,previous?:MaskLayout):MaskLayout{
 const margin=field?fieldMaskMargin(position):SCROLL_MARGIN;
 const maskWidth=position.width+2*PAD+3*margin,maskHeight=position.height+2*PAD+3*margin;
 const keep=previous&&covers(previous,position)&&(!field||previous.width<=maskWidth&&previous.height<=maskHeight)?previous:undefined;
 const x=keep?.x??Math.floor(position.x/margin)*margin-PAD-margin;
 const y=keep?.y??Math.floor(position.y/margin)*margin-PAD-margin;
 const width=keep?.width??maskWidth;
 const height=keep?.height??maskHeight;
 const runs:GlyphRun[]=[];
 const local=(value:number)=>Math.round(value*64)/64;
 for(const run of layout.runs){
  const left=local(-run.x),top=local(-run.y),{element}=run;
  if(left+run.width<x||left>x+width||top+run.height<y||top>y+height)continue;
  const simple=!run.wrapped&&element.childNodes.length===1&&element.firstChild?.nodeType===Node.TEXT_NODE;
  if(!simple&&!field)continue;
  const parts=simple?[{text:element.textContent??'',rect:{left:left+layout.point.left,top:top+layout.point.top,width:run.width,height:run.height},node:element.firstChild!}]:
   textSlices(element);
  const fragments:GlyphRun[]=[];
  let supported=true;
  for(const {text,rect,node} of parts){
   if(!text.trim())continue;
   const style=getComputedStyle(node.parentElement!);
   const stroke=parseFloat(style.webkitTextStrokeWidth)||0;
   if(text.includes('\t')||style.textTransform!=='none'||style.fontVariantCaps!=='normal'||style.fontFeatureSettings!=='normal'||
      style.fontVariationSettings!=='normal'||!field&&stroke>0){
    supported=false;break;
   }
   fragments.push({element,first:fragments.length===0,stroke,contourScale:textContourScale(parseFloat(style.fontWeight)||400,stroke,parseFloat(style.fontSize)),text,x:local(rect.left-layout.point.left),y:local(rect.top-layout.point.top),
    width:rect.width,height:rect.height,font:`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
    direction:style.direction==='rtl'?'rtl':'ltr',kerning:style.fontKerning as CanvasFontKerning,
    letterSpacing:style.letterSpacing==='normal'?'0px':style.letterSpacing,
    wordSpacing:style.wordSpacing==='normal'?'0px':style.wordSpacing,
   });
  }
  if(supported)runs.push(...fragments);
 }
 return {x,y,width,height,runs};
}
function sameMask(a:MaskLayout|undefined,b:MaskLayout){
 return a?.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&a.runs.length===b.runs.length&&a.runs.every((old,i)=>{
  const next=b.runs[i];
  return old.first===next.first&&old.stroke===next.stroke&&old.contourScale===next.contourScale&&old.text===next.text&&old.font===next.font&&old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height&&
   old.direction===next.direction&&old.kerning===next.kerning&&old.letterSpacing===next.letterSpacing&&old.wordSpacing===next.wordSpacing;
 });
}
export function rasterDocumentGlyphMask(canvas:HTMLCanvasElement,layout:MaskLayout,ratio:number,field:boolean){
 canvas.width=Math.ceil(layout.width*ratio);canvas.height=Math.ceil(layout.height*ratio);
 const ctx=canvas.getContext('2d');
 if(!ctx)return [];
 ctx.scale(ratio,ratio);
 ctx.fillStyle=ctx.strokeStyle='#fff';
 ctx.lineJoin='round';
 const drawn:number[]=[];
 let configured:GlyphRun|undefined;
 const configure=(run:GlyphRun)=>{
  if(configured===run)return;
  configured=run;
  ctx.font=run.font;
  ctx.direction=run.direction;
  ctx.textAlign=run.direction==='rtl'?'right':'left';
  ctx.fontKerning=run.kerning;
  ctx.letterSpacing=run.letterSpacing;
  ctx.wordSpacing=run.wordSpacing;
  // Alpha remains the original glyph coverage; red carries its contour scale.
  // Glow paths consume alpha only, so they retain their existing mask.
  ctx.fillStyle=ctx.strokeStyle=field?`rgb(${Math.round(255*run.contourScale/MAX_TEXT_CONTOUR_SCALE)} 255 255)`:'#fff';
 };
 let pending:{run:GlyphRun;baseline:number}[]=[];
 let first=0,supported=true;
 const flush=()=>{
  if(!pending.length||!supported)return;
  for(const {run,baseline} of pending){
   configure(run);
   const x=run.x-layout.x+(run.direction==='rtl'?run.width:0),y=run.y-layout.y+baseline;
   ctx.fillText(run.text,x,y);
   if(run.stroke>0){ctx.lineWidth=run.stroke*(field?1:2);ctx.strokeText(run.text,x,y);}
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
function createSurface(mode:GpuPixelGlowMode,layer:HTMLElement,onLoss:()=>void){
 const renderer=new THREE.WebGLRenderer({alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false});
 renderer.autoClear=false;
 renderer.debug.onShaderError=()=>{throw Error('Document GPU glow shader failed');};
 layer.append(renderer.domElement);
 renderer.domElement.addEventListener('webglcontextlost',onLoss);
 const glow=createMipmapTextGlow(renderer);
 const canvas=document.createElement('canvas');
 const field=mode==='field',cached=mode==='cached'||field;
 const createMask=()=>{
  const texture=new THREE.CanvasTexture(canvas);
  texture.magFilter=THREE.LinearFilter;
  texture.minFilter=cached?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
  texture.generateMipmaps=cached;
  return texture;
 };
 let mask=createMask(),maskWidth=canvas.width,maskHeight=canvas.height;
 const halo=cached?new THREE.WebGLRenderTarget(1,1,{format:field?THREE.RGBAFormat:THREE.RedFormat,depthBuffer:false}):undefined;
 const contourMask=field?createDocumentContour(renderer):undefined;
 const composite=contourMask?createDocumentColorComposite(mask,halo!.texture,contourMask.texture):undefined;
 let gaussian:ReturnType<typeof createGaussianTextGlow>|undefined;
 let bakedTechnique:FieldGlowTechnique|undefined;
 let bakedMaskVersion=-1,bakedGlow=0,bakedSpread=0,bakedContourVersion=-1,bakedContourRadius=0;
 let viewportWidth=0,viewportHeight=0;
 const uniforms={
  mask:{value:mask},backdrop:{value:null as THREE.Texture|null},motif:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},motifBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},flatColor:{value:new THREE.Vector3()},
  strength:{value:1},contrast:{value:0},suppression:{value:0},fixedGlow:{value:false},contour:{value:false},layered:{value:false},
 };
 const material=field?undefined:new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,
  fragmentShader:cached?cachedFragment:emissionFragment,uniforms:{...uniforms,halo:{value:halo?.texture??null}},
  blending:THREE.NoBlending,depthTest:false,depthWrite:false,toneMapped:false});
 return {renderer,canvas,uniforms,composite:composite?.uniforms,
  uploadMask(){
   if(canvas.width===maskWidth&&canvas.height===maskHeight){
    mask.needsUpdate=true;
    return;
   }
   // WebGL texture storage keeps its original size even when its source canvas resizes.
   mask.dispose();
   mask=createMask();
   uniforms.mask.value=mask;
   if(composite)composite.uniforms.mask.value=mask;
   maskWidth=canvas.width;maskHeight=canvas.height;
   bakedMaskVersion=bakedContourVersion=-1;
  },
  setSize(width:number,height:number){
   if(viewportWidth===width&&viewportHeight===height)return;
   renderer.setSize(width,height,false);
   if(!halo)glow.setSize(width,height);
   viewportWidth=width;viewportHeight=height;
  },
  render(options:MipmapGlowOptions,technique:FieldGlowTechnique='mipmap',contourWidth=1){
   if(composite&&contourMask){
    const radius=contourWidth*(options.pixelRatio??1);
    if(composite.uniforms.hasContour.value&&(bakedContourVersion!==mask.version||bakedContourRadius!==radius)){
     contourMask.bake(mask,radius);
     bakedContourVersion=mask.version;
     bakedContourRadius=radius;
    }
    if(composite.uniforms.hasGlow.value){
     if(bakedMaskVersion!==mask.version||bakedSpread!==options.spread||bakedTechnique!==technique){
      const pixelRatio=options.pixelRatio??1;
      const {width,height}=mask.image;
      const haloScale=Math.min(1,1/pixelRatio,Math.sqrt(MAX_SURFACE_PIXELS/(width*height)));
      if(technique==='gaussian'){
       gaussian??=createGaussianTextGlow(renderer);
       gaussian.bake(mask,halo!,options.spread,pixelRatio,haloScale);
      }else{
       glow.bakeCoverage(mask,halo!,{...options,glow:1},true,haloScale);
      }
      bakedTechnique=technique;
      bakedMaskVersion=mask.version;bakedSpread=options.spread;
     }
    }
    glow.renderColor(composite.material);
    return;
   }
   if(halo){
    // Position, image frames and ink settings only affect the final draw.
    if(bakedMaskVersion!==mask.version||bakedGlow!==options.glow||bakedSpread!==options.spread){
     glow.bakeCoverage(mask,halo,options);
     bakedMaskVersion=mask.version;
     bakedGlow=options.glow;
     bakedSpread=options.spread;
    }
    glow.renderColor(material!);
   }else{
    glow.renderEmission(material!);
    glow.renderToScreen(options);
   }
  },
  dispose(){
   renderer.domElement.removeEventListener('webglcontextlost',onLoss);
   renderer.domElement.remove();
   gaussian?.dispose();composite?.material.dispose();contourMask?.dispose();halo?.dispose();glow.dispose();mask.dispose();material?.dispose();
   renderer.dispose();renderer.forceContextLoss();
  },
 };
}

export function createDocumentGpuGlow(mode:GpuPixelGlowMode,view:EditorView,frameHost:HTMLElement,refreshLayout:()=>void,canRepaint:()=>boolean){
 const overlay=document.createElement('div'),layer=document.createElement('div');
 const field=mode==='field';
 const activeAttribute=field?'data-document-color-field-active':'data-document-gpu-glow-active';
 overlay.className='cm-document-gpu-overlay';
 overlay.setAttribute('aria-hidden','true');
 layer.className='cm-document-gpu-glow';
 layer.hidden=true;
 // A canvas positioned at scrollTop inside the scroller can keep the old scroll extent after reflow.
 overlay.append(layer);
 view.dom.prepend(overlay);
 let surface:ReturnType<typeof createSurface>|undefined,closed=false,failed=false,visible=false;
 let maskLayout:MaskLayout|undefined,measuredViewportWidth=0,maskRatio=0,drawn:number[]=[],painted=new Set<HTMLElement>(),marksDirty=false;
 let renderedWidth=0,renderedHeight=0;
 let lastPaint:ReturnType<typeof documentGpuGlowPaint>,lastKey='';
 let fields:ReturnType<typeof createDocumentColorFields>|undefined;
 const fixedColor=new THREE.Color();
 let slots:{url:string;texture?:THREE.Texture}[]=[];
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
  for(const slot of slots)slot.texture?.dispose();
  slots=[];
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
 const stopCenter=visibleTextCenter.onRepaint(()=>{if(field?documentGpuGlowPaint(frameHost)?.palette?.centerImagePixels:frameHost.hasAttribute('data-scene-text-centered'))requestPosition();});
 function syncFrames(urls:readonly string[],encoded:boolean){
  if(slots.length===urls.length&&slots.every((slot,i)=>slot.url===urls[i]))return;
  for(const slot of slots)slot.texture?.dispose();
  lastKey='';
  slots=urls.map(url=>({url}));
  for(const slot of slots){
   const image=new Image();
   image.src=slot.url;
   void image.decode().then(()=>{
    if(closed||!slots.includes(slot))return;
    const texture=new THREE.Texture(image);
    texture.colorSpace=THREE.NoColorSpace;
    texture.minFilter=texture.magFilter=encoded?THREE.NearestFilter:THREE.LinearFilter;
    texture.generateMipmaps=false;
    texture.needsUpdate=true;
    slot.texture=texture;
    requestPosition();
   }).catch(()=>{});
  }
 }
 function render(position?:Position){
  if(closed||failed||!position){suspend();return;}
  const paint=documentGpuGlowPaint(frameHost),palette=paint?.palette;
  if(!paint||!palette){suspend();return;}
  if(!field){
   const urls=documentWallpaperBitmaps(frameHost);
   if(!urls?.length){suspend();return;}
   syncFrames(urls,frameHost.hasAttribute('data-scene-text-encoded'));
   if(!slots.every(slot=>slot.texture)){suspend();return;}
  }
  const {x,y,width,height,screenX,screenY,layerX,layerY}=position;
  const paintChanged=lastPaint!==paint;
  if(!maskLayout||field&&measuredViewportWidth!==width||!covers(maskLayout,position)){
   suspend();refreshLayout();return;
  }
  if(!maskLayout.runs.length){suspend();return;}
  try{
   surface??=createSurface(mode,layer,fail);
   const {renderer,canvas,uniforms,composite}=surface;
   if(field)fields??=createDocumentColorFields(renderer,frameHost,requestPosition);
   const spread=paint.glowSpread??TEXT_GLOW_SPREAD.initial;
   const colorFields=fields?.update(!(paint.fixedGlow&&paint.glowColor)&&(paint.glow??0)>0?spread:0);
   if(field&&!colorFields){suspend();return;}
   const [frameWidth,frameHeight]=colorFields?[colorFields.width,colorFields.height]:document.documentElement.style
    .getPropertyValue('--scene-text-frame-size').split(' ').map(value=>parseFloat(value));
   if(!(frameWidth>0&&frameHeight>0)){suspend();return;}
   const bounds=field?colorFields?.bounds:frameHost.hasAttribute('data-scene-text-centered')?visibleTextCenter.bounds:undefined;
   const sizeX=width+2*PAD,sizeY=height+2*PAD;
   const rasterArea=field||mode==='cached'?maskLayout.width*maskLayout.height:sizeX*sizeY;
   const deviceRatio=field?Math.min(window.devicePixelRatio||1,2):1;
   const maskLimit=field?MAX_FIELD_COVERAGE_PIXELS:MAX_SURFACE_PIXELS;
   const edgeLimit=Math.min(MAX_SURFACE_EDGE,renderer.capabilities.maxTextureSize);
   const ratio=Math.min(deviceRatio,Math.sqrt(maskLimit/rasterArea),edgeLimit/Math.max(maskLayout.width,maskLayout.height));
   const outputRatio=field?Math.min(deviceRatio,Math.sqrt(maskLimit/(sizeX*sizeY)),edgeLimit/Math.max(sizeX,sizeY)):ratio;
   const drawKey=JSON.stringify([x,y,width,height,screenX,screenY,layerX,layerY,frameWidth,frameHeight,bounds,ratio,outputRatio]);
   if(visible&&lastKey===drawKey&&!paintChanged&&!colorFields?.rebuilt){if(marksDirty)publishMarks();return;}
   if(maskRatio!==ratio){
    drawn=rasterDocumentGlyphMask(canvas,maskLayout,ratio,field);
    surface.uploadMask();
    maskRatio=ratio;
    marksDirty=true;
   }
   if(!drawn.length){suspend();return;}
   const pixelWidth=Math.max(1,Math.round(sizeX*outputRatio)),pixelHeight=Math.max(1,Math.round(sizeY*outputRatio));
   surface.setSize(pixelWidth,pixelHeight);
   layer.style.left=`${layerX}px`;layer.style.top=`${layerY}px`;
   layer.style.width=`${width}px`;layer.style.height=`${height}px`;
   const output=renderer.domElement.style;
   // At native resolution, put the canvas on the browser's physical pixel grid.
   const pixelAligned=field&&Math.abs(outputRatio-window.devicePixelRatio)<.00001;
   const offsetX=pixelAligned?Math.round((screenX-PAD)*outputRatio)/outputRatio-(screenX-PAD):0;
   const offsetY=pixelAligned?Math.round((screenY-PAD)*outputRatio)/outputRatio-(screenY-PAD):0;
   const outputWidth=pixelAligned?pixelWidth/outputRatio:sizeX;
   const outputHeight=pixelAligned?pixelHeight/outputRatio:sizeY;
   output.left=`${offsetX-PAD}px`;output.top=`${offsetY-PAD}px`;
   output.width=`${outputWidth}px`;output.height=`${outputHeight}px`;
   const coordinates=composite??uniforms;
   coordinates.surface.value.set(screenX+offsetX,screenY+offsetY,outputWidth-2*PAD,outputHeight-2*PAD);
   coordinates.padding.value.set(PAD,PAD);
   coordinates.maskBounds.value.set(maskLayout.x-x-offsetX,maskLayout.y-y-offsetY,canvas.width/maskRatio,canvas.height/maskRatio);
   if(composite)composite.exactCoverage.value=pixelAligned&&Math.abs(maskRatio-outputRatio)<.00001;
   coordinates.backdropSize.value.set(frameWidth,frameHeight);
   if(bounds){
    const viewportWidth=field?frameWidth:window.innerWidth,viewportHeight=field?frameHeight:window.innerHeight;
    coordinates.motifBounds.value.set(bounds.left*viewportWidth,bounds.top*viewportHeight,
     (bounds.right-bounds.left)*viewportWidth,(bounds.bottom-bounds.top)*viewportHeight);
   }
   else coordinates.motifBounds.value.set(0,0,frameWidth,frameHeight);
   if(paintChanged){
    coordinates.fixedGlow.value=!!paint.fixedGlow&&!!paint.glowColor;
    if(coordinates.fixedGlow.value){
     fixedColor.setStyle(paint.glowColor!,THREE.LinearSRGBColorSpace);
     coordinates.fixedColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
    }
   }
   if(composite&&colorFields){
    const {base,motif,baseGlow,motifGlow}=colorFields;
    [composite.baseFill.value,composite.baseContour.value]=base;
    [composite.motifFill.value,composite.motifContour.value]=motif??base;
    composite.baseGlow.value=baseGlow;
    composite.motifGlow.value=motifGlow;
    composite.layered.value=!!motif;
    if(paintChanged){
     composite.hasContour.value=!!palette.pixelContourV2;
     const layers=textGlowLayers(paint.glow??0,spread);
     composite.hasGlow.value=layers.length>0;
     if(layers.length)composite.glowOpacity.value.set(layers[0].opacity,layers[1].opacity,layers[2].opacity);
    }
   }else{
    uniforms.backdrop.value=(slots[1]??slots[0]).texture!;
    uniforms.motif.value=slots[0].texture!;
    uniforms.layered.value=slots.length>1;
    const strength=paletteInk(palette),suppression=imagePixelDensitySuppression(palette);
    uniforms.strength.value=strength;
    uniforms.contour.value=!!palette.pixelContourV2;
    uniforms.contrast.value=palette.pixelContrastStrength??1;
    uniforms.suppression.value=suppression;
    if(suppression===1){
     const flat=weightedPaletteRGB(palette);
     const split=IMAGE_PIXEL_FILL_SPLIT;
     uniforms.flatColor.value.set(...(strength===1?flat:flat.map(n=>split+(1-split)*n)) as [number,number,number]);
    }
   }
   surface.render({glow:paint.glow??0,spread,pixelRatio:ratio},
    paint.fieldGlowTechnique,field?pixelContourValue('width',palette.pixelContourTuning):1);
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
  mode,
  read(layout:PixelLayout){
   const position=failed?undefined:readPosition(view,layout.point);
   return position?{position,layout:readMask(position,layout,field,maskLayout)}:undefined;
  },
  update(measured:MeasuredGlow|undefined){
   if(!measured){maskLayout=undefined;invalidateMask();suspend();return;}
   const {position,layout}=measured;
   // CodeMirror can replace viewport spans between its measure read and write.
   if(layout.runs.some(run=>!view.contentDOM.contains(run.element))){
    maskLayout=undefined;invalidateMask();suspend();refreshLayout();return;
   }
   if(!sameMask(maskLayout,layout))invalidateMask();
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
   for(const slot of slots)slot.texture?.dispose();
   slots=[];fields?.dispose();surface?.dispose();overlay.remove();
  },
 };
}
