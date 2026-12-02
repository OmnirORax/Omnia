import type {EditorView} from '@codemirror/view';
import * as THREE from 'three';
import {decodeImagePixelFillGLSL,IMAGE_PIXEL_FILL_SPLIT} from '../properties/imagePixelContrast.ts';
import {pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {imagePixelDensitySuppression,paletteInk,weightedPaletteRGB,type GpuPixelGlowMode} from '../properties/textPalette.ts';
import {TEXT_EMISSION_THRESHOLD,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {documentWallpaperBitmaps} from '../scene/documentWallpaper.ts';
import {createMipmapTextGlow,mipmapGlowPadding,mipmapGlowVertex,type MipmapGlowOptions} from '../scene/mipmapTextGlow.ts';
import {documentGpuGlowPaint} from '../ui/palettePaint.ts';
import type {PixelLayout} from './imagePixelPresentation.ts';
import {visibleTextCenter} from './visibleTextCenter.ts';

const PAD=mipmapGlowPadding(TEXT_GLOW_SPREAD.max);
const SCROLL_MARGIN=128;
const MAX_SURFACE_PIXELS=1_048_576;
const MAX_SURFACE_EDGE=4096;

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
type Position=Bounds&{screenX:number;screenY:number;scrollX:number;scrollY:number};
type GlyphRun=Bounds&{element:HTMLElement;text:string;font:string;direction:'ltr'|'rtl';kerning:CanvasFontKerning;letterSpacing:string;wordSpacing:string};
type MaskLayout=Bounds&{runs:GlyphRun[]};
type MeasuredGlow={position:Position;layout:MaskLayout};

function readPosition(view:EditorView,point:PixelLayout['point']):Position|undefined{
 if(Math.abs(view.scaleX-1)>.01||Math.abs(view.scaleY-1)>.01)return;
 const scroller=view.scrollDOM,rect=scroller.getBoundingClientRect();
 const screenX=rect.left+scroller.clientLeft,screenY=rect.top+scroller.clientTop;
 const width=scroller.clientWidth,height=scroller.clientHeight;
 if(!width||!height)return;
 return {x:screenX-point.left,y:screenY-point.top,width,height,screenX,screenY,scrollX:scroller.scrollLeft,scrollY:scroller.scrollTop};
}
function covers(mask:Bounds,position:Position){
 return position.x-PAD>=mask.x&&position.y-PAD>=mask.y&&
  position.x+position.width+PAD<=mask.x+mask.width&&position.y+position.height+PAD<=mask.y+mask.height;
}
function readMask(position:Position,layout:PixelLayout,previous?:MaskLayout):MaskLayout{
 const keep=previous&&covers(previous,position)?previous:undefined;
 const x=keep?.x??Math.floor(position.x/SCROLL_MARGIN)*SCROLL_MARGIN-PAD-SCROLL_MARGIN;
 const y=keep?.y??Math.floor(position.y/SCROLL_MARGIN)*SCROLL_MARGIN-PAD-SCROLL_MARGIN;
 const width=keep?.width??position.width+2*PAD+3*SCROLL_MARGIN;
 const height=keep?.height??position.height+2*PAD+3*SCROLL_MARGIN;
 const runs:GlyphRun[]=[];
 for(const run of layout.runs){
  const left=-run.x,top=-run.y,{element}=run;
  if(left+run.width<x||left>x+width||top+run.height<y||top>y+height)continue;
  const text=element.textContent??'';
  if(element.childNodes.length!==1||element.firstChild?.nodeType!==3||!text.trim()||text.includes('\t'))continue;
  const style=getComputedStyle(element);
  if(style.textTransform!=='none'||style.fontVariantCaps!=='normal'||style.fontFeatureSettings!=='normal'||
     style.fontVariationSettings!=='normal'||parseFloat(style.webkitTextStrokeWidth)>0)continue;
  runs.push({element,text,x:left,y:top,width:run.width,height:run.height,
   font:`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
   direction:style.direction==='rtl'?'rtl':'ltr',kerning:style.fontKerning as CanvasFontKerning,
   letterSpacing:style.letterSpacing==='normal'?'0px':style.letterSpacing,
   wordSpacing:style.wordSpacing==='normal'?'0px':style.wordSpacing,
  });
 }
 return {x,y,width,height,runs};
}
function sameMask(a:MaskLayout|undefined,b:MaskLayout){
 return a?.x===b.x&&a.y===b.y&&a.width===b.width&&a.height===b.height&&a.runs.length===b.runs.length&&a.runs.every((old,i)=>{
  const next=b.runs[i];
  return old.text===next.text&&old.font===next.font&&old.x===next.x&&old.y===next.y&&old.width===next.width&&old.height===next.height&&
   old.direction===next.direction&&old.kerning===next.kerning&&old.letterSpacing===next.letterSpacing&&old.wordSpacing===next.wordSpacing;
 });
}
function rasterMask(canvas:HTMLCanvasElement,layout:MaskLayout,ratio:number){
 canvas.width=Math.ceil(layout.width*ratio);canvas.height=Math.ceil(layout.height*ratio);
 const ctx=canvas.getContext('2d');
 if(!ctx)return [];
 ctx.scale(ratio,ratio);
 ctx.fillStyle='#fff';
 const drawn:number[]=[];
 for(const [index,run] of layout.runs.entries()){
  ctx.font=run.font;
  ctx.direction=run.direction;
  ctx.textAlign=run.direction==='rtl'?'right':'left';
  ctx.fontKerning=run.kerning;
  ctx.letterSpacing=run.letterSpacing;
  ctx.wordSpacing=run.wordSpacing;
  const metrics=ctx.measureText(run.text);
  // Canvas shaping can differ from DOM layout. Keep the SVG halo when it does.
  if(Math.abs(metrics.width-run.width)>Math.max(1.5,run.width*.015))continue;
  ctx.fillText(run.text,run.x-layout.x+(run.direction==='rtl'?run.width:0),run.y-layout.y+metrics.fontBoundingBoxAscent);
  drawn.push(index);
 }
 return drawn;
}
function createSurface(mode:GpuPixelGlowMode,layer:HTMLElement,onLoss:()=>void){
 const renderer=new THREE.WebGLRenderer({alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false});
 renderer.autoClear=false;
 renderer.debug.onShaderError=()=>{throw Error('Document GPU glow shader failed');};
 layer.append(renderer.domElement);
 renderer.domElement.addEventListener('webglcontextlost',onLoss);
 const glow=createMipmapTextGlow(renderer);
 const canvas=document.createElement('canvas'),mask=new THREE.CanvasTexture(canvas);
 const cached=mode==='cached';
 mask.magFilter=THREE.LinearFilter;
 mask.minFilter=cached?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
 mask.generateMipmaps=cached;
 const halo=cached?new THREE.WebGLRenderTarget(1,1,{format:THREE.RedFormat,depthBuffer:false}):undefined;
 let bakedMaskVersion=-1,bakedGlow=0,bakedSpread=0;
 let viewportWidth=0,viewportHeight=0;
 const uniforms={
  mask:{value:mask},backdrop:{value:null as THREE.Texture|null},motif:{value:null as THREE.Texture|null},
  surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},motifBounds:{value:new THREE.Vector4()},
  backdropSize:{value:new THREE.Vector2()},padding:{value:new THREE.Vector2()},fixedColor:{value:new THREE.Vector3()},flatColor:{value:new THREE.Vector3()},
  strength:{value:1},contrast:{value:0},suppression:{value:0},fixedGlow:{value:false},contour:{value:false},layered:{value:false},
 };
 const material=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,
  fragmentShader:cached?cachedFragment:emissionFragment,uniforms:{...uniforms,halo:{value:halo?.texture??null}},
  blending:THREE.NoBlending,depthTest:false,depthWrite:false,toneMapped:false});
 return {renderer,canvas,mask,uniforms,
  setSize(width:number,height:number){
   if(viewportWidth===width&&viewportHeight===height)return;
   renderer.setSize(width,height,false);
   if(!halo)glow.setSize(width,height);
   viewportWidth=width;viewportHeight=height;
  },
  render(options:MipmapGlowOptions){
   if(halo){
    // Position, image frames and ink settings only affect the final draw.
    if(bakedMaskVersion!==mask.version||bakedGlow!==options.glow||bakedSpread!==options.spread){
     glow.bakeCoverage(mask,halo,options);
     bakedMaskVersion=mask.version;
     bakedGlow=options.glow;
     bakedSpread=options.spread;
    }
    glow.renderColor(material);
   }else{
    glow.renderEmission(material);
    glow.renderToScreen(options);
   }
  },
  dispose(){
   renderer.domElement.removeEventListener('webglcontextlost',onLoss);
   renderer.domElement.remove();
   halo?.dispose();glow.dispose();mask.dispose();material.dispose();
   renderer.dispose();renderer.forceContextLoss();
  },
 };
}

export function createDocumentGpuGlow(mode:GpuPixelGlowMode,view:EditorView,frameHost:HTMLElement,refreshLayout:()=>void,canRepaint:()=>boolean){
 const layer=document.createElement('div');
 layer.className='cm-document-gpu-glow';
 layer.setAttribute('aria-hidden','true');
 layer.hidden=true;
 view.scrollDOM.prepend(layer);
 let surface:ReturnType<typeof createSurface>|undefined,closed=false,failed=false,visible=false;
 let maskLayout:MaskLayout|undefined,maskRatio=0,drawn:number[]=[],painted=new Set<HTMLElement>(),marksDirty=false;
 let lastPaint:ReturnType<typeof documentGpuGlowPaint>,lastKey='';
 const fixedColor=new THREE.Color();
 let slots:{url:string;texture?:THREE.Texture}[]=[];
 const key={};
 function suspend(){
  if(!visible)return;
  visible=false;layer.hidden=true;frameHost.removeAttribute('data-document-gpu-glow-active');
 }
 function fail(){
  failed=true;suspend();
  for(const slot of slots)slot.texture?.dispose();
  slots=[];
  surface?.dispose();surface=undefined;
 }
 function publishMarks(){
  const next=new Set(drawn.map(index=>maskLayout!.runs[index].element));
  for(const old of painted)if(!next.has(old))old.removeAttribute('data-gpu-glow-glyph');
  for(const element of next)if(!painted.has(element))element.setAttribute('data-gpu-glow-glyph','');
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
 const stopCenter=visibleTextCenter.onRepaint(()=>{if(frameHost.hasAttribute('data-scene-text-centered'))requestPosition();});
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
  const paint=documentGpuGlowPaint(frameHost),palette=paint?.palette,urls=documentWallpaperBitmaps(frameHost);
  if(!paint||!palette||!urls?.length){suspend();return;}
  syncFrames(urls,frameHost.hasAttribute('data-scene-text-encoded'));
  if(!slots.every(slot=>slot.texture)){suspend();return;}
  const {x,y,width,height,screenX,screenY,scrollX,scrollY}=position;
  if(!maskLayout||!covers(maskLayout,position)){
   suspend();refreshLayout();return;
  }
  if(!maskLayout.runs.length){suspend();return;}
  const frameSize=document.documentElement.style.getPropertyValue('--scene-text-frame-size').split(' ').map(value=>parseFloat(value));
  const [frameWidth,frameHeight]=frameSize;
  if(!(frameWidth>0&&frameHeight>0)){suspend();return;}
  const centered=frameHost.hasAttribute('data-scene-text-centered');
  const bounds=centered?visibleTextCenter.bounds:undefined;
  const sizeX=width+2*PAD,sizeY=height+2*PAD;
  const rasterArea=mode==='cached'?maskLayout.width*maskLayout.height:sizeX*sizeY;
  const ratio=Math.min(1,Math.sqrt(MAX_SURFACE_PIXELS/rasterArea),MAX_SURFACE_EDGE/Math.max(maskLayout.width,maskLayout.height));
  const drawKey=JSON.stringify([x,y,width,height,screenX,screenY,scrollX,scrollY,frameWidth,frameHeight,bounds]);
  if(visible&&lastKey===drawKey&&lastPaint===paint){if(marksDirty)publishMarks();return;}
  try{
   surface??=createSurface(mode,layer,fail);
   const {renderer,canvas,mask,uniforms}=surface;
   if(maskRatio!==ratio){
    drawn=rasterMask(canvas,maskLayout,ratio);
    mask.needsUpdate=true;
    maskRatio=ratio;
    marksDirty=true;
   }
   if(!drawn.length){suspend();return;}
   const pixelWidth=Math.max(1,Math.floor(sizeX*ratio)),pixelHeight=Math.max(1,Math.floor(sizeY*ratio));
   surface.setSize(pixelWidth,pixelHeight);
   layer.style.left=`${scrollX}px`;layer.style.top=`${scrollY}px`;
   layer.style.width=`${width}px`;layer.style.height=`${height}px`;
   const output=renderer.domElement.style;
   output.left=output.top=`-${PAD}px`;output.width=`${sizeX}px`;output.height=`${sizeY}px`;
   uniforms.surface.value.set(screenX,screenY,width,height);
   uniforms.padding.value.set(PAD,PAD);
   uniforms.maskBounds.value.set(maskLayout.x-x,maskLayout.y-y,canvas.width/maskRatio,canvas.height/maskRatio);
   uniforms.backdrop.value=(slots[1]??slots[0]).texture!;
   uniforms.motif.value=slots[0].texture!;
   uniforms.layered.value=slots.length>1;
   uniforms.backdropSize.value.set(frameWidth,frameHeight);
   if(bounds)uniforms.motifBounds.value.set(bounds.left*window.innerWidth,bounds.top*window.innerHeight,
    (bounds.right-bounds.left)*window.innerWidth,(bounds.bottom-bounds.top)*window.innerHeight);
   else uniforms.motifBounds.value.set(0,0,frameWidth,frameHeight);
   const strength=paletteInk(palette),suppression=imagePixelDensitySuppression(palette);
   uniforms.strength.value=strength;
   uniforms.contour.value=!!palette.pixelContourV2;
   uniforms.contrast.value=palette.pixelContrastStrength??1;
   uniforms.suppression.value=suppression;
   uniforms.fixedGlow.value=!!paint.fixedGlow&&!!paint.glowColor;
   if(uniforms.fixedGlow.value){
    fixedColor.setStyle(paint.glowColor!,THREE.LinearSRGBColorSpace);
    uniforms.fixedColor.value.set(fixedColor.r,fixedColor.g,fixedColor.b);
   }
   if(suppression===1){
    const flat=weightedPaletteRGB(palette);
    const split=IMAGE_PIXEL_FILL_SPLIT;
    uniforms.flatColor.value.set(...(strength===1?flat:flat.map(n=>split+(1-split)*n)) as [number,number,number]);
   }
   surface.render({glow:paint.glow??0,spread:paint.glowSpread??TEXT_GLOW_SPREAD.initial,pixelRatio:ratio});
   if(marksDirty)publishMarks();
   if(!visible){
    frameHost.setAttribute('data-document-gpu-glow-active','');
    layer.hidden=false;visible=true;
   }
   lastKey=drawKey;lastPaint=paint;
  }catch{fail();}
 }
 return {
  mode,
  read(layout:PixelLayout){
   const position=failed?undefined:readPosition(view,layout.point);
   return position?{position,layout:readMask(position,layout,maskLayout)}:undefined;
  },
  update(measured:MeasuredGlow|undefined){
   if(!measured){suspend();return;}
   if(!sameMask(maskLayout,measured.layout)){maskRatio=0;lastKey='';marksDirty=true;}
   else if(maskLayout?.runs.some((run,index)=>run.element!==measured.layout.runs[index].element))marksDirty=true;
   maskLayout=measured.layout;
   render(measured.position);
  },
  requestPosition,suspend,
  invalidateMask(){maskRatio=0;lastKey='';},
  dispose(){
   closed=true;observer.disconnect();stopCenter();suspend();
   for(const element of painted)element.removeAttribute('data-gpu-glow-glyph');
   for(const slot of slots)slot.texture?.dispose();
   slots=[];surface?.dispose();layer.remove();
  },
 };
}
