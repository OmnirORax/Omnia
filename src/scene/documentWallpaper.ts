import {createImagePixelOutline} from './imagePixelOutline.ts';
import {createImagePixelVariation} from './imagePixelVariation.ts';
import {paletteInk,imagePixelDensitySuppression,PIXEL_DENSITY_RADIUS_DEFAULT,weightedPaletteRGB,type TextPalette} from '../properties/textPalette.ts';
import {type MotifCopyMode,type MotifExtent,type MotifMask,type MotifPoint,type MotifTuning,type PixelMotifs} from '../properties/pixelMotifs.ts';
import {acquireImagePixelInk,imagePixelInkGLSL,type ImagePixelInk} from '../properties/imagePixelInk.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {wallpaperSampleGLSL,type WallpaperSampleUniforms} from './wallpaperSample.ts';
import {visibleTextCenter,type ScreenTextBounds} from '../text/visibleTextCenter.ts';
import {imagePixelContourGLSL,pixelContourPackGLSL,pixelContourValue,type PixelContourTuning} from '../properties/imagePixelContour.ts';
import {imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {layoutMotifField,rasterMotifSelection} from './motifMapper.ts';
import {createIdleTextWork} from '../text/idleTextWork.ts';

type Frame={key:string;sourceKey:string;scale:number;inverse:number;centered:boolean;layered:boolean;extent:MotifExtent;pitch:number;fit:boolean;ink:ImagePixelInk;strength:number;debug:boolean;contourV2:boolean;coloredContour:boolean;contourTuning?:Required<Omit<PixelContourTuning,'width'>>;contrast:number;correctionSmoothness:number;densitySuppression:number;densityRadius:readonly [number,number];densityFlatInk?:readonly [number,number,number];whiteContrast:boolean;bounds?:ScreenTextBounds;motifs?:PixelMotifs;copies?:{mode:MotifCopyMode;tuning:MotifTuning;carrier:boolean};carrierMask?:Uint8Array;fitAspect?:number;layout?:PixelMotifs;texture:{value:THREE.Texture|null};uses:number;immediateUses:number;revision?:number;target?:THREE.WebGLRenderTarget;url?:string};
type WallpaperConsumer={ink:ReturnType<typeof acquireTextWallpaper>;present?:()=>void};
const frames=new Map<string,Frame>(),consumers=new Map<HTMLElement,WallpaperConsumer>();
const listeners=new Set<()=>void>();
const previewListeners=new Set<()=>void>();
const displayedBitmaps=new Map<HTMLElement,readonly string[]>(),bitmapHolds=new Map<string,number>(),retiredBitmaps=new Set<string>();
export function documentWallpaperBitmaps(host:HTMLElement){
 return displayedBitmaps.get(host);
}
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
function displayBitmaps(host:HTMLElement,url?:string,base?:string){
 const before=displayedBitmaps.get(host)??[],next=[...new Set([url,base].filter((value):value is string=>!!value))];
 for(const keep of next)if(!before.includes(keep))bitmapHolds.set(keep,(bitmapHolds.get(keep)??0)+1);
 for(const old of before)if(!next.includes(old)){
  const count=bitmapHolds.get(old)!;
  if(count>1)bitmapHolds.set(old,count-1);
  else{bitmapHolds.delete(old);if(retiredBitmaps.delete(old))URL.revokeObjectURL(old);}
 }
 if(next.length)displayedBitmaps.set(host,next);else displayedBitmaps.delete(host);
}
function syncTextCenter(){
 const active=[...frames.values()];
 visibleTextCenter.setEnabled(active.some(frame=>frame.centered),active.some(frame=>!!frame.copies?.carrier),
  !active.some(frame=>frame.centered&&frame.immediateUses>0));
}
function retainWallpaperFrame(palette:TextPalette){
 const centered=!!palette.centerImagePixels,motifs=palette.pixelMotifs;
 const cropInk=motifs?.inkPalette,layered=centered||!!cropInk;
 const ink=acquireImagePixelInk(cropInk?{...palette,...cropInk}:palette),scale=palette.scale??1,inverse=Number(!!palette.inverseDistribution);
 const extent=centered?palette.motifExtent??'finite':'finite';
 const pitch=extent==='finite'?1:(palette.motifTuning?.pitch??100)/100;
 const fit=centered&&!!palette.motifFit;
 const stamp=motifs?.inkMask??motifs?.carrierInk;
 const copies=centered&&stamp?{mode:palette.motifCopies??'adaptive',tuning:palette.motifTuning??{},carrier:palette.motifGrouping==='carrier'}:undefined;
 const debug=!!palette.debugPattern,strength=debug?1:paletteInk(palette);
 const contourV2=!debug&&!!palette.pixelContourV2;
 const densityMode=palette.pixelVariationMode==='density';
 const densitySuppression=imagePixelDensitySuppression(palette);
 const coloredContour=contourV2&&(palette.pixelContrastStrength??1)>0;
 const contourTuning=coloredContour?{
  triggerRatio:pixelContourValue('triggerRatio',palette.pixelContourTuning),
  hueTolerance:pixelContourValue('hueTolerance',palette.pixelContourTuning),
  minimumChroma:pixelContourValue('minimumChroma',palette.pixelContourTuning),
  targetRatio:pixelContourValue('targetRatio',palette.pixelContourTuning),
  gain:pixelContourValue('gain',palette.pixelContourTuning),
 }:undefined;
 const contrast=densitySuppression===1||contourV2||palette.pixelContrast===false?0:palette.pixelContrastStrength??1;
 const densityRadius=(densitySuppression>0&&densitySuppression<1?palette.pixelVariationDensityRadius:undefined)??PIXEL_DENSITY_RADIUS_DEFAULT;
 // Foreground and base share the main palette at the flat endpoint.
 const densityFlatInk=densitySuppression>0?weightedPaletteRGB(palette):undefined;
 const correctionSmoothness=!debug&&!densityMode&&(contrast>0||coloredContour)?palette.pixelCorrectionSmoothness??0:0;
 const whiteContrast=cropInk
  ?palette.motifCrop?.swatches?.includes('n0')!==false
  :palette.motifOverrides?.n0!==false&&palette.motifOverrides?.['#000000']!==false;
 const sourceKey=JSON.stringify([ink.key,scale,inverse,centered,layered,strength,debug,contourV2,coloredContour,contourTuning,contrast,correctionSmoothness,whiteContrast,motifs?.image,motifs?.size,motifs?.patches,motifs?.polygon,motifs?.mask,extent,pitch,fit,stamp,copies]);
 const key=sourceKey+'|'+JSON.stringify([densitySuppression,densityRadius,densityFlatInk]);
 let frame=frames.get(key);
 if(frame)ink.release();
 else{frame={key,sourceKey,scale,inverse,centered,layered,extent,pitch,fit,ink,strength,debug,contourV2,coloredContour,contourTuning,contrast,correctionSmoothness,densitySuppression,densityRadius,densityFlatInk,whiteContrast,motifs,copies,texture:{value:null},uses:0,immediateUses:0};frames.set(key,frame);}
 const waitForIdle=palette.pixelWaitForIdle!==false;
 frame.uses++;
 if(!waitForIdle)frame.immediateUses++;
 const owned=frame;
 const notify=()=>{
  if(owned.centered)syncTextCenter();
  for(const listener of listeners)listener();
 };
 if(owned.uses===1||!waitForIdle&&owned.immediateUses===1)notify();
 return {key:owned.key,texture:owned.texture,centered:owned.centered,layered:owned.layered,waitForIdle,release(){
  if(!waitForIdle)owned.immediateUses--;
  if(--owned.uses){
   if(!waitForIdle&&!owned.immediateUses)notify();
   return;
  }
  frames.delete(owned.key);owned.ink.release();owned.target?.dispose();
  if(owned.url)retireBitmap(owned.url);
  notify();
 }};
}
/** Centered motifs and ordinary Image Pixels use the same frame cache. */
export function acquireTextWallpaper(palette:TextPalette){
 const motif=retainWallpaperFrame(palette);
 const base=motif.layered&&!palette.debugPattern?retainWallpaperFrame({
  ...palette,centerImagePixels:false,pixelMotifs:undefined,scale:1,inverseDistribution:false,
 }):undefined;
 return {...motif,baseKey:base?.key,baseTexture:base?.texture,release(){motif.release();base?.release();}};
}
// Interpolation before decoding can mix contour tags or cross the Pale encoding split.
const usesEncodedInk=(frame?:Frame)=>!!frame&&(frame.contourV2||frame.strength<1);
function setDocumentFrame(host:HTMLElement,url?:string,centered=false,base?:string,encoded=false){
 displayBitmaps(host,url,base);
 if(url)host.style.setProperty('--document-image-frame',`url(${JSON.stringify(url)})`);
 else host.style.removeProperty('--document-image-frame');
 if(base)host.style.setProperty('--document-image-base',`url(${JSON.stringify(base)})`);
 else host.style.removeProperty('--document-image-base');
 host.toggleAttribute('data-scene-text-frame',!!url);
 host.toggleAttribute('data-scene-text-centered',!!url&&centered);
 host.toggleAttribute('data-scene-text-layered',!!url&&!!base);
 host.toggleAttribute('data-scene-text-encoded',!!url&&encoded);
}
function syncDocumentFrame(host:HTMLElement,consumer?:WallpaperConsumer,updateBitmap=true){
 if(!consumer){setDocumentFrame(host);return;}
 const {ink}=consumer;
 const foreground=frames.get(ink.key),background=ink.baseKey?frames.get(ink.baseKey):undefined;
 const motif=foreground?.url,base=background?.url;
 const incompleteLayer=ink.baseKey&&(!motif||!base);
 if(displayedBitmaps.has(host)&&(!motif||incompleteLayer))return;
 consumer.present?.();
 if(!updateBitmap)return;
 if(incompleteLayer)setDocumentFrame(host,base,false,undefined,usesEncodedInk(background));
 else setDocumentFrame(host,motif,ink.centered,base,usesEncodedInk(foreground)||usesEncodedInk(background));
}
export function useDocumentWallpaper(host:HTMLElement,palette?:TextPalette,present?:()=>void){
 const previous=consumers.get(host),next=palette&&acquireTextWallpaper(palette);
 if(previous?.ink.key===next?.key&&previous?.ink.baseKey===next?.baseKey&&previous?.ink.waitForIdle===next?.waitForIdle){
  next?.release();
  if(previous){previous.present=present;if(present)syncDocumentFrame(host,previous,false);}
  return;
 }
 const consumer=next?{ink:next,present}:undefined;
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

/** Rebuild only after an image, authored color setting, viewport or palette change. */
export function createDocumentWallpaper(renderer:THREE.WebGLRenderer,uniforms:WallpaperSampleUniforms,requestPaint=()=>{}){
 let width=1,height=1,revision=0,sourceRevision=0,running=false,closed=false,pending=false,immediatePending=false;
 let sourceImage:string|undefined;
 const imagePixelInk={value:null as THREE.Texture|null},imagePixelSaturation={value:1},imagePixelAbsoluteSaturation={value:-1},imagePixelBrightness={value:1},imagePixelScale={value:1},imagePixelInverse={value:0};
 const imagePixelCentered={value:false},imagePixelLayered={value:false};
 const imageTextBounds={value:new THREE.Vector4(0,0,1,1)};
 const imageInkContourThresholds={value:new THREE.Vector3()};
 const imageCorrectionFootprint={value:new THREE.Vector2()};
 const imageInkStrength={value:1},imageInkDebug={value:false},imageInkWhiteContrast={value:true},imageInkContrast={value:1},imageInkContourV2={value:false},imageInkColoredContour={value:false};
 const motifRepeat={value:new THREE.Vector2()},motifPitch={value:1};
 const motifCount={value:0},motifSize={value:new THREE.Vector2(1,1)},motifGridSize={value:new THREE.Vector2(1,1)};
 // Rows hold source rectangles and destination transforms for each patch.
 const motifPatches={value:new THREE.DataTexture(new Float32Array(8),1,2,THREE.RGBAFormat,THREE.FloatType)};
 const motifRegion={value:null as THREE.DataTexture|null},hasMotifRegion={value:false};
 let rasterizedRegion:readonly MotifPoint[]|undefined;
 let rasterizedMask:MotifMask|undefined;
 let quad:FullScreenQuad|undefined,material:THREE.ShaderMaterial|undefined;
 let outline:ReturnType<typeof createImagePixelOutline>|undefined;
 let variation:ReturnType<typeof createImagePixelVariation>|undefined;
 let variationInput:{key:string;revision:number;classifyOnly:boolean}|undefined;
 const available=()=>!closed&&frames.size>0&&!!uniforms.image.value;
 const clear=(keepDisplayed=false)=>{
  outline?.dispose();outline=undefined;
  variation?.dispose();variation=undefined;variationInput=undefined;
  if(!keepDisplayed)for(const host of consumers.keys())setDocumentFrame(host);
  for(const frame of frames.values()){
   frame.texture.value=null;frame.target?.dispose();frame.target=undefined;
   if(frame.url)retireBitmap(frame.url);frame.url=undefined;
  }
  if(!keepDisplayed)document.documentElement.style.removeProperty('--scene-text-frame-size');
 };
 const idleCapture=createIdleTextWork(()=>void capture(false));
 const quickCapture=createIdleTextWork(()=>void capture(!livePreview()));
 const schedule=()=>{
  if(running||!pending||!available())return;
  if(livePreview()||immediatePending&&[...frames.values()].some(frame=>frame.immediateUses>0)){
   idleCapture.cancel();quickCapture.request(false);
  }else{
   quickCapture.cancel();idleCapture.request();
  }
 };
 const invalidate=()=>{revision++;pending=immediatePending=true;schedule();};
 const refresh=()=>{sourceRevision++;invalidate();};
 const demand=()=>{
  const documents=new Set<string>();
  for(const {ink} of consumers.values()){documents.add(ink.key);if(ink.baseKey)documents.add(ink.baseKey);}
  for(const [key,frame] of frames)if(!documents.has(key)){if(frame.url)retireBitmap(frame.url);frame.url=undefined;}
  if(outline&&![...frames.values()].some(frame=>frame.coloredContour)){outline.dispose();outline=undefined;}
  if(variation&&![...frames.values()].some(frame=>frame.densitySuppression>0)){variation.dispose();variation=undefined;variationInput=undefined;}
  if(!frames.size)document.documentElement.style.removeProperty('--scene-text-frame-size');
  invalidate();
 };
 listeners.add(demand);
 const previewChanged=()=>{
  if(livePreview())schedule();
  else invalidate();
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
 const stopCarrier=visibleTextCenter.onCarrier(invalidate);
 async function capture(immediateOnly:boolean){
  if(!available())return;
  const active=[...frames.values()];
  const requested=immediateOnly?active.filter(frame=>frame.immediateUses>0):active;
  const captured=revision,capturedSource=sourceRevision;running=true;immediatePending=false;
  // A live capture can finish after the next geometry change. Publish the
  // completed frame while new geometry is queued, as long as it is still used.
  const current=(frame:Frame)=>available()&&(captured===revision||
   immediateOnly&&frame.immediateUses>0&&frames.get(frame.key)===frame&&sourceRevision===capturedSource);
  pending=requested.length<active.length;
  if(!requested.length){running=false;schedule();return;}
  const aspect=fitAspect();
  const bounds=visibleTextCenter.bounds,textCarrier=visibleTextCenter.carrierMask;
  imageTextBounds.value.set(bounds.left,1-bounds.bottom,bounds.right,1-bounds.top);
  const preview=livePreview();
  const scale=Math.min(1,Math.sqrt((preview?SLIDER_PREVIEW_PIXELS:STATIC_PIXELS)/(width*height*active.length)));
  let nextUrl:string|undefined;
  try{
   if(!quad){
    material=new THREE.ShaderMaterial({
     // Animation and transient selection feedback never alter the applied text image.
     uniforms:{...uniforms,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0},imagePixelInk,imagePixelSaturation,imagePixelAbsoluteSaturation,imagePixelBrightness,imagePixelScale,imagePixelInverse,imagePixelCentered,imagePixelLayered,imageTextBounds,imageInkStrength,imageInkDebug,imageInkWhiteContrast,imageInkContrast,imageInkContourV2,imageInkColoredContour,imageInkContourThresholds,imageCorrectionFootprint,motifCount,motifSize,motifGridSize,motifPatches,motifRegion,hasMotifRegion,motifRepeat,motifPitch},
     depthTest:false,depthWrite:false,toneMapped:false,
     vertexShader:'varying vec2 screenUV; void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
     fragmentShader:`${wallpaperSampleGLSL}${imagePixelInkGLSL}${imagePixelContrastGLSL}${imagePixelContourGLSL}${pixelContourPackGLSL}
      uniform float imagePixelScale; uniform float imagePixelInverse;
      uniform bool imagePixelCentered, imagePixelLayered;
      uniform vec4 imageTextBounds;
      uniform float imageInkStrength;
      uniform bool imageInkDebug;
      uniform float imageInkContrast;
      uniform bool imageInkContourV2, imageInkColoredContour;
      uniform vec3 imageInkContourThresholds;
      uniform vec2 imageCorrectionFootprint;
      uniform bool imageInkWhiteContrast;
      uniform vec2 motifRepeat;
      uniform float motifPitch;
      uniform int motifCount; uniform vec2 motifSize; uniform vec2 motifGridSize;
      uniform highp sampler2D motifPatches;
      uniform sampler2D motifRegion;
      uniform bool hasMotifRegion;
      varying vec2 screenUV;
      vec2 centeredUV(){
       vec2 point=(screenUV-.5)/(imagePixelScale*motifPitch);
       if(imagePixelInverse>.5)point=-point;
       return point+.5;
      }
      vec4 sampleMotifs(){
       vec2 cover=wallpaperCover();
       vec2 tile=(vec2(screenUV.x,1.0-screenUV.y)-.5)*cover/imagePixelScale;
       if(imagePixelInverse>.5)tile=-tile;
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
       return mapMotifPixel(vec4(displayColour(texel.rgb),texel.a),displayColour(colourWallpaperPixel(texel.rgb)),uv,motifGridSize,false);
      }
      void main(){
       vec4 ink=vec4(0.0);
       vec3 background=vec3(0.0);
       bool mappedInPlace=motifCount==0&&!imagePixelLayered&&imagePixelScale==1.0&&imagePixelInverse<=.5;
       if(motifCount>0)ink=sampleMotifs();
       else if(!imagePixelLayered){
        vec2 pixelUV=(screenUV-.5)/imagePixelScale+.5;
        if(imagePixelInverse>.5)pixelUV=vec2(1.0)-pixelUV;
        vec3 sampled=displayColour(sampleWallpaper(fract(pixelUV)));
        ink=vec4(mapImagePixel(sampled),1.0);
        if(mappedInPlace)background=sampled;
       }
       if(!imageInkDebug&&ink.a>0.0){
        bool smoothCorrection=imageCorrectionFootprint.x>0.0;
        if(smoothCorrection||(!mappedInPlace&&(imageInkContrast>0.0||imageInkColoredContour))){
         vec2 backdropUV=imagePixelCentered?mix(imageTextBounds.xy,imageTextBounds.zw,screenUV):screenUV;
         background=smoothCorrection?sampleStaticWallpaperDisplay(backdropUV,imageCorrectionFootprint)
          :displayColour(sampleWallpaper(backdropUV));
        }
        // The contour prepass carries backdrop light in alpha and restores coverage later.
        if(imageInkColoredContour&&!needsImagePixelContour(ink.rgb)&&needsColoredImagePixelContour(ink.rgb,background,imageInkStrength,imageInkContourThresholds))
         ink.a=.25+.5*contourLight(background);
        if(!imageInkColoredContour){
         ink.rgb=encodeImagePixelFill(ink.rgb,imageInkStrength,background,imageInkWhiteContrast,imageInkContrast);
         if(imageInkContourV2)ink.rgb=packImagePixelContour(ink.rgb,vec3(0.0),false,false,false);
        }
       }
       gl_FragColor=ink;
      }`,
    });
    quad=new FullScreenQuad(material);
   }
   for(const frame of requested){
    if(!current(frame))return;
    const w=preview&&frame.target?frame.target.width:Math.max(1,Math.floor(width*scale));
    const h=preview&&frame.target?frame.target.height:Math.max(1,Math.floor(height*scale));
    const carrierMask=frame.copies?.carrier?textCarrier:undefined,fit=frame.fit?aspect:undefined;
    const geometryChanged=frame.carrierMask!==carrierMask||frame.fitAspect!==fit;
    const boundsChanged=frame.centered&&!frame.debug&&frame.bounds!==bounds;
    const rebuild=geometryChanged||boundsChanged||frame.revision!==sourceRevision||!frame.target||frame.target.width!==w||frame.target.height!==h;
    if(rebuild){
     const filter=usesEncodedInk(frame)?THREE.NearestFilter:THREE.LinearFilter;
     frame.target??=new THREE.WebGLRenderTarget(w,h,{depthBuffer:false,minFilter:filter,magFilter:filter});
     frame.target.setSize(w,h);
     imagePixelInk.value=frame.ink.texture;imagePixelSaturation.value=frame.ink.saturation;imagePixelScale.value=frame.scale;imagePixelInverse.value=frame.inverse;
     imagePixelBrightness.value=frame.ink.brightness;
     imagePixelAbsoluteSaturation.value=frame.ink.absoluteSaturation;
     imagePixelCentered.value=frame.centered;
     imagePixelLayered.value=frame.layered;
     imageInkStrength.value=frame.strength;
     imageInkDebug.value=frame.debug;
     imageInkWhiteContrast.value=frame.whiteContrast;
     imageInkContrast.value=frame.contrast;
     const texture=uniforms.image.value!;
     const hasMipmaps=(texture.generateMipmaps||texture.mipmaps.length>1)&&
      texture.minFilter!==THREE.LinearFilter&&texture.minFilter!==THREE.NearestFilter;
     imageCorrectionFootprint.value.set(0,0);
     if(frame.correctionSmoothness>0&&hasMipmaps){
      // A logarithmic slider spans one screen pixel to the viewport's short side.
      // Keep at least the existing capture footprint when the frame is smaller.
      const pixels=Math.min(width,height)**frame.correctionSmoothness;
      const spanX=frame.centered?bounds.right-bounds.left:1,spanY=frame.centered?bounds.bottom-bounds.top:1;
      imageCorrectionFootprint.value.set(Math.max(pixels/width,spanX/w),Math.max(pixels/height,spanY/h));
     }
     imageInkContourV2.value=frame.contourV2;
     imageInkColoredContour.value=frame.coloredContour;
     const tuning=frame.contourTuning;
     if(tuning)imageInkContourThresholds.value.set(tuning.triggerRatio,tuning.hueTolerance,tuning.minimumChroma);
     motifRepeat.value.set(Number(frame.extent.includes('x')),Number(frame.extent.includes('y')));
     motifPitch.value=frame.pitch;
     const source=frame.motifs?.image===undefined||frame.motifs.image===sourceImage?frame.motifs:undefined;
     let motifs=source;
     if(source&&(frame.fit||frame.copies)){
      if(!frame.layout||geometryChanged){
       frame.layout=layoutMotifField(source,{
        aspect:fit,unlimited:frame.fit&&!!frame.copies,screen:carrierMask,mode:frame.copies?.mode??'adaptive',tuning:frame.copies?.tuning??{limit:0},
        scale:frame.scale*frame.pitch,inverse:!!frame.inverse,extent:frame.extent,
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
      const variationPass=frame.densityFlatInk?(variation??=createImagePixelVariation()):undefined;
      const inkTarget=variationPass?.source??frame.target;
      const classifyOnly=frame.coloredContour&&frame.densitySuppression===1;
      // Density/radius edits only change the final blend. Reuse the existing
      // input buffers when the source image, paint and capture size agree.
      const reuseInput=!!variationPass&&variationInput?.key===frame.sourceKey&&variationInput.revision===sourceRevision&&
       variationInput.classifyOnly===classifyOnly&&inkTarget.width===w&&inkTarget.height===h;
      if(!reuseInput){
       if(variationPass){variationInput=undefined;variationPass.source.setSize(w,h);}
       if(frame.coloredContour&&!classifyOnly){
        outline??=createImagePixelOutline();
        outline.source.setSize(w,h);
        renderer.setRenderTarget(outline.source);quad.render(renderer);
        outline.render(renderer,inkTarget,frame.strength,
         frame.centered?bounds.right-bounds.left:1,frame.centered?bounds.bottom-bounds.top:1,tuning);
       }else{
        renderer.setRenderTarget(inkTarget);quad.render(renderer);
       }
      }
      if(variationPass&&frame.densityFlatInk){
       variationPass.render(renderer,frame.target,frame.densitySuppression,frame.densityRadius,frame.densityFlatInk,frame.strength,frame.contourV2,classifyOnly,reuseInput);
       // Layered inputs can change with text geometry or carrier content.
       if(!frame.layered)variationInput={key:frame.sourceKey,revision:sourceRevision,classifyOnly};
      }
     }finally{renderer.setRenderTarget(previous);}
     frame.revision=sourceRevision;
     frame.carrierMask=carrierMask;
     frame.fitAspect=fit;
     frame.bounds=bounds;
    }
    const hosts=[...consumers].filter(([, {ink}])=>ink.key===frame.key||ink.baseKey===frame.key);
    if(hosts.length&&(rebuild||!frame.url)){
     const target=frame.target!;
     const bytes=new Uint8Array(w*h*4);
     await renderer.readRenderTargetPixelsAsync(target,0,0,w,h,bytes);
     if(!current(frame)||frame.target!==target)return;
     for(let at=0;at<bytes.length;at+=4){const r=bytes[at];bytes[at]=bytes[at+2];bytes[at+2]=r;}
     nextUrl=URL.createObjectURL(wallpaperBitmap(w,h,bytes,frame.layered));
     const image=new Image();image.src=nextUrl;await image.decode();
     if(!current(frame)||frame.target!==target)return;
     document.documentElement.style.setProperty('--scene-text-frame-size',`${width}px ${height}px`);
     const previous=frame.url;frame.url=nextUrl;nextUrl=undefined;
     for(const [host] of hosts){const consumer=consumers.get(host);if(consumer)syncDocumentFrame(host,consumer);}
     if(previous)retireBitmap(previous);
    }
    frame.texture.value=frame.target!.texture;
   }
   requestPaint();
  }catch{/* Keep the resolved motif palette until a static capture is available. */}
  finally{if(nextUrl)URL.revokeObjectURL(nextUrl);running=false;if(pending)schedule();}
 }
 return {
  refresh,
  reset(image?:string){sourceImage=image;clear(!!uniforms.image.value);refresh();},
  resize(w:number,h:number){if(w!==width||h!==height){width=w;height=h;clear(true);refresh();}},
  dispose(){closed=true;listeners.delete(demand);previewListeners.delete(previewChanged);stopCenter();stopCarrier();idleCapture.dispose();quickCapture.dispose();clear();quad?.dispose();material?.dispose();motifRegion.value?.dispose();motifPatches.value.dispose();},
 };
}
