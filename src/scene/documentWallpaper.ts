import {activeUiEmission,v3BWThreshold,type ActiveUiEmission} from '../properties/uiEmission.ts';
import {createUiEmissionField} from './uiEmissionField.ts';
import {colorFieldTextures,createImagePixelColorField} from './imagePixelColorField.ts';
import {createGaussianTextGlow} from './gaussianTextGlow.ts';
import {createImagePixelOutline} from './imagePixelOutline.ts';
import {paletteInk,type TextPalette} from '../properties/textPalette.ts';
import {type MotifCopyMode,type MotifExtent,type MotifMask,type MotifPoint,type MotifTuning,type PixelMotifs} from '../properties/pixelMotifs.ts';
import {acquireImagePixelInk,imagePixelInkGLSL,type ImagePixelInk} from '../properties/imagePixelInk.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {wallpaperSampleGLSL,type WallpaperSampleUniforms} from './wallpaperSample.ts';
import {visibleTextCenter,type ScreenTextBounds} from '../text/visibleTextCenter.ts';
import {imagePixelContourGLSL,pixelContourPackGLSL,pixelContourValue,type PixelContourTuning} from '../properties/imagePixelContour.ts';
import {imagePixelContrastGLSL,SELECTIVE_CONTRAST} from '../properties/imagePixelContrast.ts';
import {layoutMotifField,rasterMotifSelection} from './motifMapper.ts';
import {createTextWork} from '../text/textWork.ts';

type Frame={uiEmission?:ActiveUiEmission;contrast:boolean;contour:boolean;classification:boolean;linear:boolean;native:boolean;selectiveRatio:number;selectiveStrength:number;field:boolean;fieldKey?:string;emissionRevision?:number;outlineAspect?:number;fieldTarget?:THREE.WebGLRenderTarget;key:string;sourceKey:string;scale:number;centered:boolean;layered:boolean;extent:MotifExtent;pitch:number;fit:boolean;ink?:ImagePixelInk;strength:number;debug:boolean;endpointFlood:boolean;contourTuning?:Required<Omit<PixelContourTuning,'width'>>;whiteContrast:boolean;bounds?:ScreenTextBounds;motifs?:PixelMotifs;copies?:{mode:MotifCopyMode;tuning:MotifTuning;carrier:boolean};carrierMask?:Uint8Array;fitAspect?:number;layout?:PixelMotifs;texture:{value:THREE.Texture|null};uses:number;revision?:number;target?:THREE.WebGLRenderTarget;url?:string;glowUrl?:string};
// Attachment two is private linear emission in V3. Other consumers retain the shared display-ink contract.
function presentationTextures(frame:Frame){
 const textures=frame.fieldTarget?.textures;
 return frame.uiEmission&&textures?[textures[0],textures[1],textures[0]]:textures;
}
type WallpaperConsumer={ink:ReturnType<typeof acquireTextWallpaper>;present?:()=>void;gpuOnly:boolean;spatialGlow:boolean};
const frames=new Map<string,Frame>(),fieldFrames=new Map<string,Frame>(),consumers=new Map<HTMLElement,WallpaperConsumer>();
const listeners=new Set<()=>void>();
const previewListeners=new Set<()=>void>();
const displayedBitmaps=new Map<HTMLElement,readonly string[]>(),bitmapHolds=new Map<string,number>(),retiredBitmaps=new Set<string>();
let sliderPreviews=0;
const livePreview=()=>sliderPreviews>0;
export function beginWallpaperSliderPreview(){
 if(sliderPreviews++===0)for(const listener of previewListeners)listener();
 let open=true;
 return ()=>{
  if(!open)return;
  open=false;
  if(--sliderPreviews===0)for(const listener of previewListeners)listener();
 };
}
function retireBitmap(url:string){
 if(bitmapHolds.has(url))retiredBitmaps.add(url);else URL.revokeObjectURL(url);
}
function displayBitmaps(host:HTMLElement,url?:string,base?:string,glow?:string){
 const before=displayedBitmaps.get(host)??[],next=[...new Set([url,base,glow].filter((value):value is string=>!!value))];
 for(const keep of next)if(!before.includes(keep))bitmapHolds.set(keep,(bitmapHolds.get(keep)??0)+1);
 for(const old of before)if(!next.includes(old)){
  const count=bitmapHolds.get(old)!;
  if(count>1)bitmapHolds.set(old,count-1);
  else{bitmapHolds.delete(old);if(retiredBitmaps.delete(old))URL.revokeObjectURL(old);}
 }
 if(next.length)displayedBitmaps.set(host,next);else displayedBitmaps.delete(host);
}
function syncTextCenter(){
 const active=[...frames.values(),...fieldFrames.values()];
 visibleTextCenter.setEnabled(active.some(frame=>frame.centered),active.some(frame=>!!frame.copies?.carrier));
}
function retainWallpaperFrame(palette:TextPalette,field:boolean,worldField:boolean){
 const cache=field&&!worldField?fieldFrames:frames;
 const uiEmission=activeUiEmission(palette);
 const centered=!uiEmission&&!!palette.centerImagePixels,motifs=uiEmission?undefined:palette.pixelMotifs;
 const cropInk=motifs?.inkPalette,layered=centered||!!cropInk;
 const ink=uiEmission?undefined:acquireImagePixelInk(cropInk?{...palette,...cropInk}:palette),scale=palette.scale??1;
 const extent=centered?palette.motifExtent??'finite':'finite';
 const pitch=extent==='finite'?1:(palette.motifTuning?.pitch??100)/100;
 const fit=centered&&!!palette.motifFit;
 const stamp=motifs?.inkMask??motifs?.carrierInk;
 const copies=centered&&stamp?{mode:palette.motifCopies??'adaptive',tuning:palette.motifTuning??{},carrier:palette.motifGrouping==='carrier'}:undefined;
 const debug=!!palette.debugPattern;
 // UI/world consumers use unpaled decorative ink. Restrict the experimental filter to document glyphs.
 const selectiveRatio=field&&!worldField&&palette.selectiveContrast?(palette.selectiveContrastRatio??SELECTIVE_CONTRAST.initial):0;
 const selectiveStrength=selectiveRatio>0?paletteInk(palette):1;
 const strength=uiEmission||debug||selectiveRatio>0?1:paletteInk(palette);
 const endpointFlood=!debug&&palette.pixelEndpointFlood!==false;
 const contourTuning=endpointFlood?{
  triggerRatio:pixelContourValue('triggerRatio',palette.pixelContourTuning),
  hueTolerance:pixelContourValue('hueTolerance',palette.pixelContourTuning),
  minimumChroma:pixelContourValue('minimumChroma',palette.pixelContourTuning),
  targetRatio:pixelContourValue('targetRatio',palette.pixelContourTuning),
  gain:pixelContourValue('gain',palette.pixelContourTuning),
 }:undefined;
 const whiteContrast=cropInk
  ?palette.motifCrop?.swatches?.includes('n0')!==false
  :palette.motifOverrides?.n0!==false;
 const contrast=palette.diagnosticContrast!==false,contour=palette.diagnosticContour!==false,classification=palette.diagnosticClassification===true,linear=!!palette.diagnosticLinear,native=!!palette.diagnosticNative;
 // Background-only controls are not part of the static inheritance/propagation cache key.
 const v4=uiEmission?.v4;
 const uiFieldKey=v4?['v4',v4.intensity,v4.saturation,v4.outputMode]:uiEmission&&[uiEmission.fillGain,uiEmission.fillOffset,uiEmission.saturation,uiEmission.emissionFloor,uiEmission.brightnessInheritance,v3BWThreshold(uiEmission)];
 const sourceKey=JSON.stringify([uiFieldKey,classification,ink?.key,scale,centered,layered,strength,debug,endpointFlood,field?null:[contourTuning,whiteContrast],motifs?.image,motifs?.size,motifs?.patches,motifs?.polygon,motifs?.mask,extent,pitch,fit,stamp,copies]);
 const key=(worldField?'world-field|':'')+sourceKey+'|'+JSON.stringify(field?[contourTuning,whiteContrast,selectiveRatio,selectiveStrength,contrast,contour,linear,native]:[native]);
 let frame=cache.get(key);
 if(frame)ink?.release();
 else{frame={uiEmission,contrast,contour,classification,linear,native,selectiveRatio,selectiveStrength,field,key,sourceKey,scale,centered,layered,extent,pitch,fit,ink,strength,debug,endpointFlood,contourTuning,whiteContrast,motifs,copies,texture:{value:null},uses:0};cache.set(key,frame);}
 frame.uses++;
 const owned=frame;
 const notify=()=>{
  if(owned.centered)syncTextCenter();
  for(const listener of listeners)listener();
 };
 if(owned.uses===1)notify();
 return {key:owned.key,texture:owned.texture,get colorTextures(){return owned.texture.value?presentationTextures(owned):undefined;},centered:owned.centered,layered:owned.layered,release(){
  if(--owned.uses)return;
  cache.delete(owned.key);owned.ink?.release();owned.target?.dispose();owned.fieldTarget?.dispose();
  if(owned.url)retireBitmap(owned.url);
  if(owned.glowUrl)retireBitmap(owned.glowUrl);
  notify();
 }};
}
/** Screen-space surfaces share the scene base field, without text-local motif fitting. */
export function screenSpatialPalette(palette?:TextPalette){
 if(!palette||palette.debugPattern)return;
 const base=palette.centerImagePixels||palette.pixelMotifs
  ?{...palette,centerImagePixels:false,pixelMotifs:undefined,scale:1}:palette;
 if(base.selectiveContrast===undefined&&base.selectiveContrastRatio===undefined&&base.selectiveShadow===undefined)return base;
 const {selectiveContrast:_,selectiveContrastRatio:__,selectiveShadow:___,...screen}=base;
 return screen;
}
/** Centered motifs and ordinary Image Pixels use the same frame cache. */
export function acquireTextWallpaper(palette:TextPalette,worldField=false){
 const field=!palette.debugPattern;
 const motif=retainWallpaperFrame(palette,field,worldField);
 const base=motif.layered&&!palette.debugPattern?retainWallpaperFrame({
  ...palette,centerImagePixels:false,pixelMotifs:undefined,scale:1,
 },field,worldField):undefined;
 return {...motif,colorField:field,baseKey:base?.key,baseTexture:base?.texture,get colorTextures(){return motif.colorTextures;},get baseColorTextures(){return base?.colorTextures;},release(){motif.release();base?.release();}};
}
// Interpolation before decoding can mix contour tags or cross the Pale encoding split.
const usesEncodedInk=(frame?:Frame)=>!!frame&&!frame.debug&&(frame.classification||frame.endpointFlood);
function setDocumentFrame(host:HTMLElement,url?:string,centered=false,base?:string,glow?:string){
 displayBitmaps(host,url,base,glow);
 if(glow)host.style.setProperty('--document-image-glow',`url(${JSON.stringify(glow)})`);
 else host.style.removeProperty('--document-image-glow');
 if(url)host.style.setProperty('--document-image-frame',`url(${JSON.stringify(url)})`);
 else host.style.removeProperty('--document-image-frame');
 if(base)host.style.setProperty('--document-image-base',`url(${JSON.stringify(base)})`);
 else host.style.removeProperty('--document-image-base');
 host.toggleAttribute('data-scene-text-frame',!!url);
 host.toggleAttribute('data-scene-text-centered',!!url&&centered);
 host.toggleAttribute('data-scene-text-layered',!!url&&!!base);
}
function syncDocumentFrame(host:HTMLElement,consumer?:WallpaperConsumer,updateBitmap=true){
 if(!consumer||consumer.gpuOnly){setDocumentFrame(host);consumer?.present?.();return;}
 const {ink}=consumer;
 const foreground=frames.get(ink.key),background=ink.baseKey?frames.get(ink.baseKey):undefined;
 const motif=foreground?.url,base=background?.url;
 const incompleteLayer=ink.baseKey&&(!motif||!base);
 if(displayedBitmaps.has(host)&&(!motif||incompleteLayer))return;
 consumer.present?.();
 if(!updateBitmap)return;
 if(incompleteLayer)setDocumentFrame(host,base,false,undefined);
 else setDocumentFrame(host,motif,ink.centered,base,consumer.spatialGlow?foreground?.glowUrl:undefined);
}
export function useDocumentWallpaper(host:HTMLElement,palette?:TextPalette,present?:()=>void,source:'document'|'spatial-fill'|'spatial-glow'='document'){
 const spatial=source!=='document',spatialGlow=source==='spatial-glow';
 const gpuOnly=!!palette&&!palette.debugPattern&&!spatial;
 const previous=consumers.get(host),next=palette&&acquireTextWallpaper(palette,spatial);
 if(!!previous?.gpuOnly===gpuOnly&&!!previous?.spatialGlow===spatialGlow&&previous?.ink.key===next?.key&&previous?.ink.baseKey===next?.baseKey){
  next?.release();
  if(previous){previous.present=present;if(present)syncDocumentFrame(host,previous,false);}
  return;
 }
 const consumer=next?{ink:next,present,gpuOnly,spatialGlow}:undefined;
 if(consumer)consumers.set(host,consumer);else consumers.delete(host);
 previous?.ink.release();
 syncDocumentFrame(host,consumer);
 for(const listener of listeners)listener();
}

const STATIC_PIXELS=2_073_600;
const SLIDER_PREVIEW_PIXELS=320_000;
/** BMP stores the GPU's bottom-up BGRA bytes without an image encoder. */
function wallpaperBitmap(width:number,height:number,bytes:Uint8Array<ArrayBuffer>,alpha:boolean){
 const dibSize=alpha?108:40,offset=14+dibSize;
 const header=new DataView(new ArrayBuffer(offset));
 header.setUint16(0,0x4D42,true);header.setUint32(2,offset+bytes.byteLength,true);header.setUint32(10,offset,true);
 header.setUint32(14,dibSize,true);header.setInt32(18,width,true);header.setInt32(22,height,true);
 header.setUint16(26,1,true);header.setUint16(28,32,true);
 if(alpha){
  // BITMAPV4 and explicit BGRA masks preserve the centered motif's coverage.
  header.setUint32(30,3,true);header.setUint32(34,bytes.byteLength,true);
  header.setUint32(54,0x00ff0000,true);header.setUint32(58,0x0000ff00,true);
  header.setUint32(62,0x000000ff,true);header.setUint32(66,0xff000000,true);
  header.setUint32(70,0x73524742,true);
 }
 return new Blob([header.buffer,bytes],{type:'image/bmp'});
}

// A painter owns its scratch targets in the renderer that samples the finished fields.
function createWallpaperFramePainter(renderer:THREE.WebGLRenderer,uniforms:WallpaperSampleUniforms,emissiveGlyphs=false){
 const imagePixelInk={value:null as THREE.Texture|null},imagePixelAbsoluteSaturation={value:1},imagePixelScale={value:1};
 const imagePixelCentered={value:false},imagePixelLayered={value:false};
 const imageTextBounds={value:new THREE.Vector4(0,0,1,1)};
 const imageInkStrength={value:1},imageInkDebug={value:false},imageEndpointFlood={value:false};
 const motifRepeat={value:new THREE.Vector2()},motifPitch={value:1};
 const classification={value:false};
 const motifCount={value:0},motifSize={value:new THREE.Vector2(1,1)},motifGridSize={value:new THREE.Vector2(1,1)};
 // Rows hold source rectangles and destination transforms for each patch.
 const motifPatches={value:new THREE.DataTexture(new Float32Array(8),1,2,THREE.RGBAFormat,THREE.FloatType)};
 const motifRegion={value:null as THREE.DataTexture|null},hasMotifRegion={value:false};
 let rasterizedRegion:readonly MotifPoint[]|undefined;
 let rasterizedMask:MotifMask|undefined;
 let quad:FullScreenQuad|undefined,material:THREE.ShaderMaterial|undefined;
 let colorField:ReturnType<typeof createImagePixelColorField>|undefined;
 let emissionField:ReturnType<typeof createUiEmissionField>|undefined;
 let outline:ReturnType<typeof createImagePixelOutline>|undefined;
 const clear=()=>{
  outline?.dispose();outline=undefined;
 };
 function render(frame:Frame,w:number,h:number,sourceImage:string|undefined,sourceRevision:number,
  aspect:number,bounds:ScreenTextBounds,textCarrier:Uint8Array|undefined,viewportWidth=w,viewportHeight=h){
  if(frame.uiEmission){
   const rebuild=frame.revision!==sourceRevision||!frame.fieldTarget||frame.fieldTarget.width!==w||frame.fieldTarget.height!==h||frame.fieldKey!==frame.key;
   if(rebuild){
    emissionField??=createUiEmissionField(renderer,uniforms);
    frame.fieldTarget??=colorFieldTextures(w,h);
    frame.fieldTarget.setSize(w,h);
    for(const texture of frame.fieldTarget.textures){texture.minFilter=texture.magFilter=THREE.LinearFilter;}
    emissionField.render(frame.fieldTarget,frame.uiEmission);
    frame.revision=sourceRevision;frame.fieldKey=frame.key;frame.emissionRevision=(frame.emissionRevision??0)+1;
   }
   frame.bounds=bounds;
   return rebuild;
  }
  if(!quad){
   material=new THREE.ShaderMaterial({
    // Animation and transient selection feedback never alter the applied text image.
    uniforms:{...uniforms,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0},imagePixelInk,imagePixelAbsoluteSaturation,imagePixelScale,imagePixelCentered,imagePixelLayered,imageTextBounds,imageInkStrength,imageInkDebug,imageEndpointFlood,classification,motifCount,motifSize,motifGridSize,motifPatches,motifRegion,hasMotifRegion,motifRepeat,motifPitch},
    depthTest:false,depthWrite:false,toneMapped:false,
    vertexShader:'varying vec2 screenUV; void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
    fragmentShader:`${wallpaperSampleGLSL}${imagePixelInkGLSL}${imagePixelContrastGLSL}${imagePixelContourGLSL}${pixelContourPackGLSL}
     uniform float imagePixelScale;
     uniform bool imagePixelCentered, imagePixelLayered;
     uniform vec4 imageTextBounds;
     uniform float imageInkStrength;
     uniform bool imageInkDebug;
     uniform bool imageEndpointFlood;
     uniform bool classification;
     uniform vec2 motifRepeat;
     uniform float motifPitch;
     uniform int motifCount; uniform vec2 motifSize; uniform vec2 motifGridSize;
     uniform highp sampler2D motifPatches;
     uniform sampler2D motifRegion;
     uniform bool hasMotifRegion;
     varying vec2 screenUV;
     vec2 centeredUV(){
      vec2 point=(screenUV-.5)/(imagePixelScale*motifPitch);
      return point+.5;
     }
     vec4 sampleMotifs(){
      vec2 cover=wallpaperCover();
      vec2 tile=(vec2(screenUV.x,1.0-screenUV.y)-.5)*cover/imagePixelScale;
      // Use the unwrapped footprint for filtering across tile and patch boundaries.
      vec2 dx=dFdx(vec2(tile.x,-tile.y)),dy=dFdy(vec2(tile.x,-tile.y));
      tile=mod(tile+motifSize*.5,motifSize);
      if(imagePixelCentered){
       vec2 point=centeredUV();
       dx=dFdx(point*motifSize);dy=dFdy(point*motifSize);
       point=mix(point,fract(point),motifRepeat);
       tile=vec2(point.x,1.0-point.y)*motifSize;
       if(any(lessThan(point,vec2(0.0)))||any(greaterThanEqual(point,vec2(1.0))))return vec4(0.0);
      }
      vec2 uv=vec2(0.0);
      float nearest=1e30;
      for(int i=0;i<motifCount;i++){
       vec3 destination=texelFetch(motifPatches,ivec2(i,1),0).xyz;
       vec2 p=(tile-destination.xy)/destination.z;
       vec4 sourceRect=texelFetch(motifPatches,ivec2(i,0),0);
       if(all(greaterThanEqual(p,vec2(0.0)))&&all(lessThan(p,sourceRect.zw))){
        uv=sourceRect.xy+p;
        if(!imagePixelLayered)break;
        if(hasMotifRegion&&texture2D(motifRegion,uv).r<.5)continue;
        vec4 texel=textureGrad(image,vec2(uv.x,1.0-uv.y),dx/destination.z,dy/destination.z);
        vec3 original=displayColour(texel.rgb);
        vec4 ink=mapMotifPixel(vec4(original,texel.a),displayColour(colourWallpaperPixel(texel.rgb)),uv,motifGridSize,true);
        if(!classification&&ink.a>0.0)ink.rgb=inheritImagePixel(displayColour(colourWallpaperPixel(texel.rgb)));
        if(ink.a>0.0)return ink;
       }
       if(imagePixelLayered)continue;
       // Extend the closest patch into the spaces left by packing irregular rectangles.
       vec2 edge=clamp(p,vec2(0.0),sourceRect.zw);
       vec2 offset=(p-edge)/cover;
       float distanceSquared=dot(offset,offset);
       if(distanceSquared<nearest){
        nearest=distanceSquared;
        uv=sourceRect.xy+min(edge,sourceRect.zw*.9999);
       }
      }
      if(imagePixelLayered)return vec4(0.0);
      vec4 texel=textureGrad(image,vec2(uv.x,1.0-uv.y),dx,dy);
      vec4 ink=mapMotifPixel(vec4(displayColour(texel.rgb),texel.a),displayColour(colourWallpaperPixel(texel.rgb)),uv,motifGridSize,false);
      if(!classification)ink.rgb=inheritImagePixel(displayColour(colourWallpaperPixel(texel.rgb)));
      return ink;
     }
     void main(){
      vec4 ink=vec4(0.0);
      if(motifCount>0)ink=sampleMotifs();
      else if(!imagePixelLayered){
       vec2 pixelUV=(screenUV-.5)/imagePixelScale+.5;
       vec3 sampled=displayColour(sampleWallpaper(fract(pixelUV)));
       ink=vec4(classification?mapImagePixel(sampled):inheritImagePixel(sampled),1.0);
      }
      if(!imageInkDebug&&ink.a>0.0){
       if(!imageEndpointFlood&&classification){
        ink.rgb=encodeVisibleImagePixelFill(mix(vec3(1.0),ink.rgb,imageInkStrength),imageInkStrength);
        ink.rgb=packImagePixelContour(ink.rgb,vec3(0.0),false,false);
       }
      }
      gl_FragColor=ink;
     }`,
   });
   quad=new FullScreenQuad(material);
  }
  const carrierMask=frame.copies?.carrier?textCarrier:undefined,fit=frame.fit?aspect:undefined;
  const geometryChanged=frame.carrierMask!==carrierMask||frame.fitAspect!==fit;
  const outlineAspect=frame.field&&frame.centered&&frame.endpointFlood
   ?Number(((bounds.right-bounds.left)/Math.max(.0001,bounds.bottom-bounds.top)).toPrecision(4)):undefined;
  const boundsChanged=frame.centered&&!frame.debug&&frame.bounds!==bounds;
  const rebuild=geometryChanged||frame.outlineAspect!==outlineAspect||!frame.field&&boundsChanged||frame.revision!==sourceRevision||!frame.target||frame.target.width!==w||frame.target.height!==h;
  if(rebuild){
   const filter=usesEncodedInk(frame)?THREE.NearestFilter:THREE.LinearFilter;
   frame.target??=new THREE.WebGLRenderTarget(w,h,{depthBuffer:false,minFilter:filter,magFilter:filter});
   frame.target.setSize(w,h);
   imagePixelInk.value=frame.ink!.texture;imagePixelScale.value=frame.scale;
   imagePixelAbsoluteSaturation.value=frame.ink!.absoluteSaturation;
   imagePixelCentered.value=frame.centered;
   imagePixelLayered.value=frame.layered;
   imageInkStrength.value=frame.strength;
   imageInkDebug.value=frame.debug;
   imageTextBounds.value.set(bounds.left,1-bounds.bottom,bounds.right,1-bounds.top);
   imageEndpointFlood.value=frame.endpointFlood;
   classification.value=frame.classification;

   motifRepeat.value.set(Number(frame.extent.includes('x')),Number(frame.extent.includes('y')));
   motifPitch.value=frame.pitch;
   const source=frame.motifs?.image===undefined||frame.motifs.image===sourceImage?frame.motifs:undefined;
   let motifs=source;
   if(source&&(frame.fit||frame.copies)){
    if(!frame.layout||geometryChanged){
     frame.layout=layoutMotifField(source,{
      aspect:fit,unlimited:frame.fit&&!!frame.copies,screen:carrierMask,mode:frame.copies?.mode??'adaptive',tuning:frame.copies?.tuning??{limit:0},
      scale:frame.scale*frame.pitch,extent:frame.extent,
     });
    }
    motifs=frame.layout;
   }else frame.layout=undefined;
   motifCount.value=motifs?.patches.length??0;
   const polygon=motifs?.polygon,mask=motifs?.mask;
   hasMotifRegion.value=!!(polygon||mask);
   if((polygon||mask)&&(polygon!==rasterizedRegion||mask!==rasterizedMask)){
    const size=512;
    const data=rasterMotifSelection(size,size,undefined,polygon,mask);
    motifRegion.value??=new THREE.DataTexture(data,size,size,THREE.RedFormat);
    motifRegion.value.image.data=data;
    motifRegion.value.needsUpdate=true;
    rasterizedRegion=polygon;rasterizedMask=mask;
   }
   if(motifs){
    motifGridSize.value.set(motifs.fill?.width??1,motifs.fill?.height??1);
    motifSize.value.set(...motifs.size);
    const count=motifs.patches.length;
    if(motifPatches.value.image.width!==count){
     motifPatches.value.dispose();
     motifPatches.value=new THREE.DataTexture(new Float32Array(count*8),count,2,THREE.RGBAFormat,THREE.FloatType);
    }
    const data=motifPatches.value.image.data!;
    motifs.patches.forEach(({source,x,y,scale},index)=>{
     data.set(source,index*4);
     data.set([x,y,scale??1],(count+index)*4);
    });
    motifPatches.value.needsUpdate=true;
   }
   const previous=renderer.getRenderTarget();
   try{
    if(frame.endpointFlood){
     outline??=createImagePixelOutline();outline.source.setSize(w,h);
     renderer.setRenderTarget(outline.source);quad.render(renderer);
     outline.render(renderer,frame.target,frame.strength,
      frame.centered?bounds.right-bounds.left:1,frame.centered?bounds.bottom-bounds.top:1);
    }else{renderer.setRenderTarget(frame.target);quad.render(renderer);}
   }finally{renderer.setRenderTarget(previous);}
   frame.revision=sourceRevision;
   frame.carrierMask=carrierMask;
   frame.fitAspect=fit;
   frame.outlineAspect=outlineAspect;
  }
  const rebuildField=frame.field&&(rebuild||frame.fieldKey!==frame.key||!frame.debug&&boundsChanged);
  if(rebuildField){
    colorField??=createImagePixelColorField(uniforms,emissiveGlyphs);
    frame.fieldTarget??=colorFieldTextures(w,h);
    frame.fieldTarget.setSize(w,h);
    const fillTexture=frame.fieldTarget.textures[0];
    const fillFilter=frame.linear?THREE.LinearFilter:THREE.NearestFilter;
    if(fillTexture.minFilter!==fillFilter){fillTexture.minFilter=fillTexture.magFilter=fillFilter;fillTexture.needsUpdate=true;}
    const field=colorField.settings;
    field.ink.value=frame.target!.texture;
    field.strength.value=frame.strength;
    field.rawInk.value=!usesEncodedInk(frame);
    field.whiteContrast.value=frame.whiteContrast;
    field.contrast.value=frame.contrast;field.contour.value=frame.contour;
    field.selectiveRatio.value=frame.selectiveRatio;
    field.selectiveStrength.value=frame.selectiveStrength;
    field.viewportSize.value.set(viewportWidth,viewportHeight);
    field.thresholds.value.set(pixelContourValue('triggerRatio',frame.contourTuning),pixelContourValue('hueTolerance',frame.contourTuning),pixelContourValue('minimumChroma',frame.contourTuning));
    field.outlineTuning.value.set(pixelContourValue('targetRatio',frame.contourTuning),pixelContourValue('gain',frame.contourTuning));
    if(frame.centered)field.bounds.value.set(bounds.left,1-bounds.bottom,bounds.right,1-bounds.top);
    else field.bounds.value.set(0,0,1,1);
    colorField.render(renderer,frame.fieldTarget);
    frame.fieldKey=frame.key;
    if(rebuild||frame.selectiveRatio>0)frame.emissionRevision=(frame.emissionRevision??0)+1;
  }
  frame.bounds=bounds;
  return rebuild||rebuildField;
 }
 return {render,clear,prune(active:Iterable<Frame>){
  const frames=[...active];
  if(outline&&!frames.some(frame=>frame.endpointFlood)){outline.dispose();outline=undefined;}
 },dispose(){clear();emissionField?.dispose();colorField?.dispose();quad?.dispose();material?.dispose();motifRegion.value?.dispose();motifPatches.value.dispose();}};
}

type ColorFieldSource={uniforms:WallpaperSampleUniforms;width:number;height:number;revision:number;image?:string};
let colorFieldSource:ColorFieldSource|undefined;
const colorFieldListeners=new Set<(carrierOnly:boolean)=>void>();
const notifyColorFields=(carrierOnly=false)=>{for(const listener of colorFieldListeners)listener(carrierOnly);};

type SharedField={frame:Frame;users:number};
type GlowField={target:THREE.WebGLRenderTarget;key:string;users:number;revision?:number;motifRevision?:number};
const rendererFields=new WeakMap<THREE.WebGLRenderer,ReturnType<typeof createRendererFields>>();
function createRendererFields(renderer:THREE.WebGLRenderer,source:ColorFieldSource){
 const painter=createWallpaperFramePainter(renderer,source.uniforms,true);
 const fields=new Map<string,SharedField>(),glows=new Map<string,GlowField>();
 let gaussian:ReturnType<typeof createGaussianTextGlow>|undefined;
 return {source,painter,fields,glows,users:0,
  bake(glow:GlowField,frame:Frame,spread:number,width:number,height:number,repeat:boolean,motif?:Frame){
   if(glow.revision===frame.emissionRevision&&glow.motifRevision===motif?.emissionRevision)return;
   gaussian??=createGaussianTextGlow(renderer);
   const texture=motif?.fieldTarget?.textures;
   gaussian.bakeColor(frame.fieldTarget!,glow.target,spread,width,height,repeat,
    texture?{ink:texture[2],coverage:texture[0]}:undefined,!!frame.uiEmission);
   glow.revision=frame.emissionRevision;glow.motifRevision=motif?.emissionRevision;
  },
  dispose(){painter.dispose();gaussian?.dispose();},
 };
}

/** Lease fields by renderer, palette coordinates, and output dimensions. */
export function createDocumentColorFields(renderer:THREE.WebGLRenderer,host:HTMLElement,changed:()=>void,screenOnly=false){
 let shared:ReturnType<typeof createRendererFields>|undefined;
 let previousWidth=0,previousHeight=0,previousLayered=false;
 const seen=new Map<'base'|'motif',{frame:Frame;revision?:number}>();
 const leased=new Map<'base'|'motif',{key:string;entry:SharedField}>();
 const glowLeases=new Map<'base'|'motif',GlowField>();
 function releaseField(slot:'base'|'motif'){
  const lease=leased.get(slot);if(!lease)return;
  leased.delete(slot);seen.delete(slot);
  if(--lease.entry.users)return;
  const {frame}=lease.entry;
  shared?.fields.delete(lease.key);frame.target?.dispose();frame.fieldTarget?.dispose();
 }
 function releaseGlow(slot:'base'|'motif'){
  const lease=glowLeases.get(slot);if(!lease)return;
  glowLeases.delete(slot);
  if(--lease.users)return;
  shared?.glows.delete(lease.key);lease.target.dispose();
 }
 function detach(){
  releaseField('base');releaseField('motif');releaseGlow('base');releaseGlow('motif');
  if(shared&&!--shared.users){
   shared.dispose();
   if(rendererFields.get(renderer)===shared)rendererFields.delete(renderer);
  }
  shared=undefined;
 }
 const fieldChanged=(carrierOnly:boolean)=>{if(!carrierOnly||!screenOnly)changed();};
 colorFieldListeners.add(fieldChanged);
 return {
  update(glowSpread:number){
   const current=colorFieldSource,consumer=consumers.get(host);
   if(!consumer?.gpuOnly||!current?.uniforms.image.value)return;
   if(shared?.source!==current){
    detach();
    const available=rendererFields.get(renderer);
    shared=available?.source===current?available:createRendererFields(renderer,current);
    rendererFields.set(renderer,shared);shared.users++;
   }
   const cache=shared;
   const {key,baseKey,centered}=consumer.ink;
   if(!baseKey)releaseField('motif');
   const bounds=visibleTextCenter.bounds,{width,height,revision,image,uniforms}=current;
   const aspect=Number(Math.max(.0001,(bounds.right-bounds.left)*width/
    (Math.max(1,(bounds.bottom-bounds.top)*height)*uniforms.imageAspect.value)).toPrecision(4));
   const preview=livePreview();
   const sameSize=previousWidth===width&&previousHeight===height&&previousLayered===!!baseKey;
   const native=fieldFrames.get(key)?.native;
   const scale=Math.min(1,native?1:Math.sqrt((preview?SLIDER_PREVIEW_PIXELS:STATIC_PIXELS)/(width*height*(baseKey?2:1))),
    renderer.capabilities.maxTextureSize/Math.max(width,height));
   let rebuilt=false;
   const render=(id:string,layer:'base'|'motif')=>{
    const description=fieldFrames.get(id)!;
    const previous=leased.get(layer)?.entry.frame;
    const previousTarget=previous?.target??previous?.fieldTarget;
    const w=preview&&!native&&sameSize&&previousTarget?previousTarget.width:Math.max(1,Math.floor(width*scale));
    const h=preview&&!native&&sameSize&&previousTarget?previousTarget.height:Math.max(1,Math.floor(height*scale));
    const leaseKey=JSON.stringify([id,w,h]);
    if(leased.get(layer)?.key!==leaseKey){
     releaseField(layer);
     let entry=cache.fields.get(leaseKey);
     if(!entry){entry={frame:{...description},users:0};cache.fields.set(leaseKey,entry);}
     entry.users++;leased.set(layer,{key:leaseKey,entry});
    }
    const frame=leased.get(layer)!.entry.frame;
    cache.painter.render(frame,w,h,image,revision,frame.fit?aspect:0,bounds,
     frame.copies?.carrier?visibleTextCenter.carrierMask:undefined,width,height);
    const previousField=seen.get(layer);
    rebuilt=rebuilt||previousField?.frame!==frame||previousField.revision!==frame.emissionRevision;
    seen.set(layer,{frame,revision:frame.emissionRevision});
    return frame;
   };
   const motif=baseKey?render(key,'motif'):undefined;
   const base=render(baseKey??key,'base');
   const emission=(slot:'base'|'motif',frame:Frame,repeat:boolean,overlay?:Frame)=>{
    const glowKey=JSON.stringify([leased.get(slot)!.key,overlay?leased.get('motif')!.key:null,glowSpread,width,height,repeat]);
    if(glowLeases.get(slot)?.key!==glowKey){
     releaseGlow(slot);
     let glow=cache.glows.get(glowKey);
     if(!glow){
      const wrap=repeat?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;
      glow={target:new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,wrapS:wrap,wrapT:wrap}),key:glowKey,users:0};
      cache.glows.set(glowKey,glow);
     }
     glow.users++;glowLeases.set(slot,glow);
    }
    const glow=glowLeases.get(slot)!;
    cache.bake(glow,frame,glowSpread,width,height,repeat,overlay);
    return glow.target.texture;
   };
   const baseGlow=glowSpread>0?emission('base',base,!base.uiEmission,centered?undefined:motif):null;
   const motifGlow=glowSpread>0&&centered&&motif?emission('motif',motif,false):baseGlow;
   if(!(centered&&motif))releaseGlow('motif');
   previousWidth=width;previousHeight=height;previousLayered=!!baseKey;
   return {baseRevision:base.emissionRevision??0,base:presentationTextures(base)!,motif:motif&&presentationTextures(motif),baseGlow,motifGlow,width,height,bounds:centered?bounds:undefined,rebuilt};
  },
  dispose(){colorFieldListeners.delete(fieldChanged);detach();},
 };
}

export function createDocumentWallpaper(renderer:THREE.WebGLRenderer,uniforms:WallpaperSampleUniforms,requestPaint=()=>{}){
 let width=1,height=1,revision=0,sourceRevision=0,running=false,closed=false,pending=false;
 let sourceImage:string|undefined;
 const painter=createWallpaperFramePainter(renderer,uniforms);
 const fieldSource:ColorFieldSource={uniforms,width,height,revision:0};
 colorFieldSource=fieldSource;
 const available=()=>!closed&&frames.size>0&&!!uniforms.image.value;
 const clear=(keepDisplayed=false)=>{
  painter.clear();
  if(!keepDisplayed)for(const host of consumers.keys())setDocumentFrame(host);
  for(const frame of frames.values()){
   frame.texture.value=null;frame.target?.dispose();frame.target=undefined;
   frame.fieldTarget?.dispose();frame.fieldTarget=undefined;
   if(frame.url)retireBitmap(frame.url);frame.url=undefined;
   if(frame.glowUrl)retireBitmap(frame.glowUrl);frame.glowUrl=undefined;
  }
  if(!keepDisplayed)document.documentElement.style.removeProperty('--scene-text-frame-size');
 };
 const quickCapture=createTextWork(()=>void capture());
 const schedule=()=>{if(!running&&pending&&available())quickCapture.request();};
 const invalidate=()=>{revision++;pending=true;schedule();};
 const refresh=()=>{sourceRevision++;fieldSource.revision=sourceRevision;notifyColorFields();invalidate();};
 const demand=()=>{
  const documents=new Set<string>(),glows=new Set<string>();
  for(const {ink,gpuOnly,spatialGlow} of consumers.values()){
   if(gpuOnly)continue;
   documents.add(ink.key);if(ink.baseKey)documents.add(ink.baseKey);
   if(spatialGlow)glows.add(ink.key);
  }
  for(const [key,frame] of frames){
   if(!documents.has(key)&&frame.url){retireBitmap(frame.url);frame.url=undefined;}
   if(!glows.has(key)&&frame.glowUrl){retireBitmap(frame.glowUrl);frame.glowUrl=undefined;}
  }
  painter.prune(frames.values());
  if(!frames.size)document.documentElement.style.removeProperty('--scene-text-frame-size');
  invalidate();
 };
 listeners.add(demand);
 const previewChanged=()=>{
  if(livePreview())schedule();
  else{invalidate();notifyColorFields();}
 };
 previewListeners.add(previewChanged);
 const fitAspect=()=>{
  const {left,top,right,bottom}=visibleTextCenter.bounds;
  const aspect=(right-left)*width/(Math.max(1,(bottom-top)*height)*uniforms.imageAspect.value);
  return Number(Math.max(.0001,aspect).toPrecision(4));
 };
 const stopCenter=visibleTextCenter.onRepaint(()=>{
  requestPaint();
  const aspect=fitAspect();
  if([...frames.values()].some(frame=>frame.fit&&frame.fitAspect!==aspect||
   frame.centered&&!frame.debug&&frame.bounds!==visibleTextCenter.bounds))invalidate();
 });
 const stopCarrier=visibleTextCenter.onCarrier(()=>{invalidate();notifyColorFields(true);});
 async function capture(){
  if(!available())return;
  const active=[...frames.values()];
  const requested=active;
  const captured=revision,capturedSource=sourceRevision;running=true;
  // A live capture can finish after the next geometry change. Publish the
  // completed frame while new geometry is queued, as long as it is still used.
  const current=(frame:Frame)=>available()&&(captured===revision||
   !livePreview()&&frames.get(frame.key)===frame&&sourceRevision===capturedSource);
  pending=requested.length<active.length;
  if(!requested.length){running=false;schedule();return;}
  const aspect=fitAspect();
  const bounds=visibleTextCenter.bounds,textCarrier=visibleTextCenter.carrierMask;
  const preview=livePreview();
  const scale=Math.min(1,Math.sqrt((preview?SLIDER_PREVIEW_PIXELS:STATIC_PIXELS)/(width*height*active.length)));
  const pendingUrls=new Set<string>();
  try{
   for(const frame of requested){
    if(!current(frame))return;
    const frameScale=frame.native?Math.min(1,renderer.capabilities.maxTextureSize/Math.max(width,height)):scale;
    const previousTarget=frame.target??frame.fieldTarget;
    const w=preview&&!frame.native&&previousTarget?previousTarget.width:Math.max(1,Math.floor(width*frameScale));
    const h=preview&&!frame.native&&previousTarget?previousTarget.height:Math.max(1,Math.floor(height*frameScale));
    const start=performance.now();
    const rebuild=painter.render(frame,w,h,sourceImage,sourceRevision,aspect,bounds,textCarrier,width,height);
    const hosts=[...consumers].filter(([, {ink,gpuOnly}])=>!gpuOnly&&(ink.key===frame.key||ink.baseKey===frame.key));
    const fill=hosts.length>0&&(rebuild||!frame.url);
    const glow=frame.field&&hosts.some(([,consumer])=>consumer.spatialGlow)&&(rebuild||!frame.glowUrl);
    if(fill||glow){
     const target=frame.fieldTarget??frame.target!;
     const stillCurrent=()=>current(frame)&&(frame.fieldTarget??frame.target)===target;
     const submitted=performance.now();
     const channels=[...(fill?['url'] as const:[]),...(glow?['glowUrl'] as const:[])];
     const bytes=new Uint8Array(w*h*4);
     const readStart=performance.now();
     // Native screen paint uses unpaled ink, including the endpoint flood's
     // borrowed colors. Both bitmap variants come from this same attachment.
     try{await renderer.readRenderTargetPixelsAsync(target,0,0,w,h,bytes,undefined,frame.field&&!frame.uiEmission?2:0);}
     catch{if(stillCurrent())frame.fieldKey=undefined;continue;}
     if(!stillCurrent())return;
     const readEnd=performance.now();
     for(let at=0;at<bytes.length;at+=4){const r=bytes[at];bytes[at]=bytes[at+2];bytes[at+2]=r;}
     const bitmaps=await Promise.allSettled(channels.map(async channel=>{
      const url=URL.createObjectURL(wallpaperBitmap(w,h,bytes,channel==='glowUrl'||(!frame.field&&frame.layered)));
      pendingUrls.add(url);
      const image=new Image();image.src=url;await image.decode();
      return {channel,url,readMs:readEnd-readStart,decodeMs:performance.now()-readEnd};
     }));
     if(!stillCurrent())return;
     if(bitmaps.some(bitmap=>bitmap.status==='rejected')){
      // Keep the previous pair if either decode fails. The next demand can
      // rebuild and publish both from the same field revision.
      frame.fieldKey=undefined;
      continue;
     }
     document.documentElement.style.setProperty('--scene-text-frame-size',`${width}px ${height}px`);
     for(const bitmap of bitmaps){
      if(bitmap.status!=='fulfilled'||!bitmap.value)continue;
      const {channel,url}=bitmap.value,previous=frame[channel];
      if(channel==='glowUrl'&&![...consumers.values()].some(c=>c.spatialGlow&&c.ink.key===frame.key))continue;
      frame[channel]=url;pendingUrls.delete(url);
      if(previous)retireBitmap(previous);
     }
     for(const [host] of hosts){const consumer=consumers.get(host);if(consumer)syncDocumentFrame(host,consumer);}
     if(frame.field){
      performance.clearMeasures('spatial-field-publication');
      performance.measure('spatial-field-publication',{start,end:performance.now(),detail:{
       width:w,height:h,submitMs:submitted-start,channels:bitmaps.flatMap(b=>b.status==='fulfilled'&&b.value?
        [{attachment:b.value.channel,readMs:b.value.readMs,decodeMs:b.value.decodeMs}]:[]),
      }});
     }
    }
    frame.texture.value=frame.target?.texture??frame.fieldTarget!.textures[0];
   }
   requestPaint();
  }catch{/* Keep the resolved motif palette until a static capture is available. */}
  finally{for(const url of pendingUrls)URL.revokeObjectURL(url);running=false;if(pending)schedule();}
 }
 return {
  refresh,
  reset(image?:string){sourceImage=fieldSource.image=image;clear(!!uniforms.image.value);refresh();},
  resize(w:number,h:number){if(w!==width||h!==height){width=fieldSource.width=w;height=fieldSource.height=h;clear(true);refresh();}},
  dispose(){closed=true;if(colorFieldSource===fieldSource){colorFieldSource=undefined;notifyColorFields();}listeners.delete(demand);previewListeners.delete(previewChanged);stopCenter();stopCarrier();quickCapture.dispose();clear();painter.dispose();},
 };
}
