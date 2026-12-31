import {WEBSITE_DEFAULTS} from '../core/websiteDefaults.ts';
import {universalHistory} from '../core/universalHistory.ts';
import {acSourceTuning,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {DEFAULT_UI_EMISSION,acBWThreshold,acBlackOnly,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {createUiEmissionField,colorFieldTextures} from './uiEmissionField.ts';
import type {MotifSourceFrame} from './motifSourceField.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import * as THREE from 'three';
import type {WallpaperSampleUniforms} from './wallpaperSample.ts';
import {visibleTextCenter,type ScreenTextBounds} from '../text/visibleTextCenter.ts';
import {createTextWork} from '../text/textWork.ts';
import {effectivePaintTuning} from './imageV2Settings.ts';
import type {AutoColorChannel} from './autoColorChannels.ts';

type Frame=MotifSourceFrame&{uiEmission:UiEmissionSettings;key:string;sourceKey:string;rawSource?:boolean;bitmap?:{material:ACInkMaterial;brightness:number};field:boolean;fieldTarget?:THREE.WebGLRenderTarget;
 fieldKey?:string;emissionRevision?:number;revision?:number;bounds?:ScreenTextBounds;carrierMask?:Uint8Array;fitAspect?:number;
 texture:{value:THREE.Texture|null};uses:number;url?:string;};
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
function retainWallpaperFrame(palette:TextPalette,field:boolean,worldField:boolean,rawSource=false,bitmap?:Frame['bitmap']){
 const cache=field&&!worldField?fieldFrames:frames;
 const uiEmission={...DEFAULT_UI_EMISSION,...palette.uiEmission,enabled:true};
 const centered=!!palette.centerImagePixels,motifs=palette.pixelMotifs,cropInk=motifs?.inkPalette;
 const layered=centered||!!cropInk||!!motifs?.polygon||!!motifs?.mask;
 const debug=!!palette.debugPattern;
 const selectedPattern=centered||!!motifs||!!palette.repeatMotifs;
 const scale=selectedPattern||debug?palette.scale??1:1;
 const pattern=selectedPattern||scale!==1;
 const extent=centered?palette.motifExtent??'finite':'finite',pitch=extent==='finite'?1:(palette.motifTuning?.pitch??100)/100;
 const fit=centered&&!!palette.motifFit,stamp=motifs?.inkMask??motifs?.carrierInk;
 const copies=centered&&stamp?{mode:palette.motifCopies??'adaptive',tuning:palette.motifTuning??{},carrier:palette.motifGrouping==='carrier'}:undefined;
 // Channel routing, backdrop effects and propagation do not invalidate source texels.
 const sourceKey=(worldField?'world-field|':'')+JSON.stringify([pattern,scale,centered,layered,debug,motifs?.image,motifs?.size,motifs?.patches,motifs?.polygon,motifs?.mask,extent,pitch,fit,stamp,copies]);
 const key=rawSource?'raw:'+sourceKey:bitmap?JSON.stringify([sourceKey,bitmap]):JSON.stringify([sourceKey,uiEmission.fillGain,uiEmission.fillOffset,uiEmission.saturation,acBWThreshold(uiEmission),acBlackOnly(uiEmission)]);
 let frame=cache.get(key);
 if(!frame){frame={uiEmission,field,key,sourceKey,rawSource,bitmap,pattern,scale,centered,layered,extent,pitch,fit,debug,motifs,copies,texture:{value:null},uses:0};cache.set(key,frame);}
 frame.uses++;
 const owned=frame,notify=()=>{if(owned.centered)syncTextCenter();for(const listener of listeners)listener();};
 if(owned.uses===1)notify();
 return {key:owned.key,texture:owned.texture,get colorTextures(){return owned.texture.value?owned.fieldTarget?.textures:undefined;},
  centered:owned.debug&&owned.centered,layered:false,baseKey:undefined as string|undefined,baseTexture:undefined as {value:THREE.Texture|null}|undefined,
  get baseColorTextures(){return undefined as THREE.Texture[]|undefined;},colorField:field,
  release(){
   if(--owned.uses)return;
   cache.delete(owned.key);owned.fieldTarget?.dispose();
   if(owned.url)retireBitmap(owned.url);
   notify();
  }};
}
/** Screen-space consumers share the existing centered motif field; only selected carriers request it. */
export function screenSpatialPalette(palette?:TextPalette,includePattern=false){
 if(!palette||palette.debugPattern)return;
 if(includePattern&&palette.centerImagePixels)return palette;
 const {centerImagePixels,repeatMotifs,pixelMotifs,motifFit,motifCrop,motifCopies,motifExtent,motifGrouping,motifTuning,scale,...base}=palette;
 return base;
}
export function acquireTextWallpaper(palette:TextPalette,worldField=false,rawSource=false){
 return retainWallpaperFrame(palette,!palette.debugPattern,worldField,rawSource);
}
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
 const frame=frames.get(consumer.ink.key),url=frame?.url;
 if(displayedBitmaps.has(host)&&!url)return;
 consumer.present?.();
 if(updateBitmap)setDocumentFrame(host,url,consumer.ink.centered,undefined,consumer.spatialGlow?url:undefined);
}
export function useDocumentWallpaper(host:HTMLElement,palette?:TextPalette,present?:()=>void,source:'document'|'spatial-fill'|'spatial-glow'='document',channel?:AutoColorChannel){
 const spatial=source!=='document',spatialGlow=source==='spatial-glow';
 const gpuOnly=!!palette&&!palette.debugPattern&&!spatial;
 const tuning=source==='spatial-fill'&&channel==='icon'?effectivePaintTuning(palette,'icon'):undefined;
 const bitmap=tuning?.material?{material:tuning.material,brightness:tuning.brightness}:undefined;
 const profile=acSourceTuning({...DEFAULT_UI_EMISSION,...palette?.uiEmission});
 // Native bitmap consumers can share the world's raw publication when no
 // material transformation is needed. A distinct bitmap is only requested
 // when its actual output pixels differ from the raw source.
 const raw=spatial&&!bitmap&&profile.fillGain===1&&profile.fillOffset===0&&profile.saturation===1&&profile.bwCutoff===0;
 const previous=consumers.get(host),next=palette&&retainWallpaperFrame(palette,!palette.debugPattern,spatial,raw,bitmap);
 if(!!previous?.gpuOnly===gpuOnly&&!!previous?.spatialGlow===spatialGlow&&previous?.ink.key===next?.key){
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
function createWallpaperFramePainter(renderer:THREE.WebGLRenderer,uniforms:WallpaperSampleUniforms){
 let emissionField:ReturnType<typeof createUiEmissionField>|undefined;
 function render(frame:Frame,w:number,h:number,sourceImage:string|undefined,sourceRevision:number,
  aspect:number,bounds:ScreenTextBounds,textCarrier:Uint8Array|undefined){
  const carrierMask=frame.copies?.carrier?textCarrier:undefined,fit=frame.fit?aspect:undefined;
  const geometryChanged=frame.carrierMask!==carrierMask||frame.fitAspect!==fit;
  const boundsChanged=frame.centered&&!frame.debug&&frame.bounds!==bounds;
  const rebuild=geometryChanged||boundsChanged||frame.revision!==sourceRevision||!frame.fieldTarget||frame.fieldTarget.width!==w||frame.fieldTarget.height!==h||frame.fieldKey!==frame.key;
  if(rebuild){
   emissionField??=createUiEmissionField(renderer,uniforms);
   frame.fieldTarget??=colorFieldTextures(w,h);
   frame.fieldTarget.setSize(w,h);
   emissionField.render(frame.fieldTarget,frame.uiEmission,frame,sourceImage,aspect,bounds,carrierMask,geometryChanged,frame.rawSource,frame.bitmap);
   frame.revision=sourceRevision;frame.fieldKey=frame.key;frame.emissionRevision=(frame.emissionRevision??0)+1;
   frame.carrierMask=carrierMask;frame.fitAspect=fit;frame.bounds=bounds;
  }
  return rebuild;
 }
 return {render,dispose(){emissionField?.dispose();}};
}
type ColorFieldSource={uniforms:WallpaperSampleUniforms;width:number;height:number;revision:number;image?:string};
let colorFieldSource:ColorFieldSource|undefined;
const colorFieldListeners=new Set<(carrierOnly:boolean)=>void>();
const notifyColorFields=(carrierOnly=false)=>{for(const listener of colorFieldListeners)listener(carrierOnly);};
// Shared raw AC color resolution. Geometry, coverage and propagation keep their own resolution.
type GlyphSmoothing={enabled:boolean;amount:number};
const GLYPH_SMOOTHING_STORAGE='omnium.glyph-smoothing.1';
function readGlyphSmoothing():GlyphSmoothing{
 try{
  const value=JSON.parse(localStorage.getItem(GLYPH_SMOOTHING_STORAGE)??'null');
  if(value&&typeof value.enabled==='boolean'&&Number.isFinite(value.amount)&&value.amount>=0&&value.amount<=99)return {enabled:value.enabled,amount:value.amount};
 }catch{/* Use the configured default when storage is unavailable or invalid. */}
 return {...WEBSITE_DEFAULTS.editor.glyphSmoothing};
}
let smoothing:GlyphSmoothing=readGlyphSmoothing(),smoothingPreview:number|undefined;
const glyphSmoothingListeners=new Set<()=>void>();
export const glyphSmoothing=()=>({...smoothing});
export function subscribeGlyphSmoothing(listener:()=>void){glyphSmoothingListeners.add(listener);return ()=>{glyphSmoothingListeners.delete(listener);};}
const smoothingStrength=()=>smoothing.enabled?(smoothingPreview??smoothing.amount):0;
const colorSourceScale=(rawSource?:boolean)=>rawSource?1-smoothingStrength()/100:1;
function smoothingChanged(){
 notifyColorFields();
 // World materials and packed labels share the asynchronous wallpaper publication.
 // No source revision bump: the painter only rebuilds when dimensions change.
 for(const listener of smoothingInvalidations)listener();
}
const smoothingInvalidations=new Set<()=>void>();
// Preserve exact fractional-grid values; only the displayed percentage is rounded.
const smoothingAmount=(n:number)=>Math.max(0,Math.min(99,n));
export function previewGlyphSmoothing(amount?:number){
 const before=smoothingStrength();
 smoothingPreview=amount===undefined?undefined:smoothingAmount(amount);
 if(before!==smoothingStrength())smoothingChanged();
}
function writeGlyphSmoothing(next:GlyphSmoothing){
 const before=smoothingStrength();
 smoothing={...next};smoothingPreview=undefined;
 // Main workspace state has its own durable slot. Active workspace branches
 // are persisted by the shared branch adapter instead, never leaking into Main.
 if(!universalHistory.branches.active&&!universalHistory.branches.transitioning){
  try{localStorage.setItem(GLYPH_SMOOTHING_STORAGE,JSON.stringify(smoothing));}catch{/* Keep the live value for this tab. */}
 }
 if(before!==smoothingStrength())smoothingChanged();
 for(const listener of glyphSmoothingListeners)listener();
}
const smoothingOwner='appearance.glyphSmoothing';
universalHistory.register(smoothingOwner,{
 read:glyphSmoothing,write:writeGlyphSmoothing,
 validate(value:GlyphSmoothing){if(!value||typeof value.enabled!=='boolean'||!Number.isFinite(value.amount)||value.amount<0||value.amount>99)throw Error('Invalid glyph smoothing settings.');},
});
export function setGlyphSmoothing(enabled:boolean,amount=smoothing.amount){
 const before=glyphSmoothing(),after={enabled,amount:smoothingAmount(amount)};
 writeGlyphSmoothing(after);
 universalHistory.record(smoothingOwner,before,after,['appearance','settings'],universalHistory.contextPath);
}

type SharedField={frame:Frame;users:number};
const rendererFields=new WeakMap<THREE.WebGLRenderer,ReturnType<typeof createRendererFields>>();
function createRendererFields(renderer:THREE.WebGLRenderer,source:ColorFieldSource){
 const painter=createWallpaperFramePainter(renderer,source.uniforms);
 return {source,painter,fields:new Map<string,SharedField>(),users:0,dispose(){painter.dispose();}};
}
/** Lease the shared canonical source field; pattern geometry and both colors are resolved in one pass. */
export function createDocumentColorFields(renderer:THREE.WebGLRenderer,host:HTMLElement,changed:()=>void,screenOnly:boolean|(()=>boolean)=false,rawSource=false){
 let shared:ReturnType<typeof createRendererFields>|undefined,lease:{key:string;entry:SharedField}|undefined;
 let previousWidth=0,previousHeight=0,seen:Frame|undefined,seenRevision:number|undefined;
 function releaseField(){
  if(!lease)return;
  const old=lease;lease=undefined;seen=undefined;
  if(--old.entry.users)return;
  shared?.fields.delete(old.key);old.entry.frame.fieldTarget?.dispose();
 }
 function detach(){
  releaseField();
  if(shared&&!--shared.users){shared.dispose();if(rendererFields.get(renderer)===shared)rendererFields.delete(renderer);}
  shared=undefined;
 }
 const fieldChanged=(carrierOnly:boolean)=>{if(!carrierOnly||!(typeof screenOnly==='function'?screenOnly():screenOnly))changed();};
 colorFieldListeners.add(fieldChanged);
 return {
  update(_glowSpread=0){
   const current=colorFieldSource,consumer=consumers.get(host);
   if(!consumer?.gpuOnly||!current?.uniforms.image.value){detach();return;}
   if(shared?.source!==current){
    detach();const available=rendererFields.get(renderer);
    shared=available?.source===current?available:createRendererFields(renderer,current);
    rendererFields.set(renderer,shared);shared.users++;
   }
   const cache=shared,{key}=consumer.ink,description=fieldFrames.get(key)!;
   const bounds=visibleTextCenter.bounds,{width,height,revision,image,uniforms}=current;
   const aspect=Number(Math.max(.0001,(bounds.right-bounds.left)*width/(Math.max(1,(bounds.bottom-bounds.top)*height)*uniforms.imageAspect.value)).toPrecision(4));
   const preview=livePreview(),sameSize=previousWidth===width&&previousHeight===height;
   // Coarsen the shared raw color field; glyph coverage stays at native resolution.
   const scale=Math.min(colorSourceScale(rawSource),Math.sqrt((preview?SLIDER_PREVIEW_PIXELS:STATIC_PIXELS)/(width*height)),renderer.capabilities.maxTextureSize/Math.max(width,height));
   const target=lease?.entry.frame.fieldTarget;
   const w=preview&&sameSize&&target?target.width:Math.max(1,Math.floor(width*scale));
   const h=preview&&sameSize&&target?target.height:Math.max(1,Math.floor(height*scale));
   const contentKey=rawSource?'raw:'+description.sourceKey:key;
   const leaseKey=JSON.stringify([contentKey,w,h]);
   if(lease?.key!==leaseKey){
    let entry=cache.fields.get(leaseKey);
    if(!entry){
     const old=lease?.entry;
     const frame:Frame={...description,key:contentKey,rawSource};
     // Transfer only an exclusively owned, same-size allocation. The new
     // content key forces a full redraw; carry its revision forward so halo
     // caches cannot mistake the reused texture for its previous contents.
     if(old?.users===1&&target?.width===w&&target.height===h){
      frame.fieldTarget=target;frame.emissionRevision=old.frame.emissionRevision;
      old.frame.fieldTarget=undefined;
     }
     entry={frame,users:0};cache.fields.set(leaseKey,entry);
    }
    releaseField();entry.users++;lease={key:leaseKey,entry};
   }
   const frame=lease!.entry.frame;
   cache.painter.render(frame,w,h,image,revision,aspect,bounds,visibleTextCenter.carrierMask);
   const rebuilt=seen!==frame||seenRevision!==frame.emissionRevision;
   seen=frame;seenRevision=frame.emissionRevision;previousWidth=width;previousHeight=height;
   return {baseRevision:frame.emissionRevision??0,base:frame.fieldTarget!.textures,motif:undefined as THREE.Texture[]|undefined,
    baseGlow:null as THREE.Texture|null,motifGlow:null as THREE.Texture|null,width,height,bounds:undefined as ScreenTextBounds|undefined,rebuilt};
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
  if(!keepDisplayed)for(const host of consumers.keys())setDocumentFrame(host);
  for(const frame of frames.values()){
   frame.texture.value=null;
   frame.fieldTarget?.dispose();frame.fieldTarget=undefined;
   if(frame.url)retireBitmap(frame.url);frame.url=undefined;
  }
  if(!keepDisplayed)document.documentElement.style.removeProperty('--scene-text-frame-size');
 };
 const quickCapture=createTextWork(()=>void capture());
 const schedule=()=>{if(!running&&pending&&available())quickCapture.request();};
 const invalidate=()=>{revision++;pending=true;schedule();};
 const refresh=()=>{sourceRevision++;fieldSource.revision=sourceRevision;notifyColorFields();invalidate();};
 const demand=()=>{
  const requested=new Set<string>();
  for(const {ink,gpuOnly} of consumers.values())if(!gpuOnly)requested.add(ink.key);
  for(const [key,frame] of frames)if(!requested.has(key)&&frame.url){retireBitmap(frame.url);frame.url=undefined;}
  if(!frames.size)document.documentElement.style.removeProperty('--scene-text-frame-size');
  invalidate();
 };
 const invalidateRaw=()=>{if(available()&&[...frames.values()].some(frame=>frame.rawSource))invalidate();};
 smoothingInvalidations.add(invalidateRaw);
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
    const frameScale=Math.min(scale,colorSourceScale(frame.rawSource),renderer.capabilities.maxTextureSize/Math.max(width,height));
    const previousTarget=frame.fieldTarget;
    const w=preview&&previousTarget?previousTarget.width:Math.max(1,Math.floor(width*frameScale));
    const h=preview&&previousTarget?previousTarget.height:Math.max(1,Math.floor(height*frameScale));
    const start=performance.now();
    const rebuild=painter.render(frame,w,h,sourceImage,sourceRevision,aspect,bounds,textCarrier);
    const hosts=[...consumers].filter(([, {ink,gpuOnly}])=>!gpuOnly&&ink.key===frame.key);
    const target=frame.fieldTarget!;
    const stillCurrent=()=>current(frame)&&frame.fieldTarget===target;
    if(hosts.length&&(rebuild||!frame.url)){
     const bytes=new Uint8Array(w*h*4);
     try{await renderer.readRenderTargetPixelsAsync(target,0,0,w,h,bytes,undefined,0);}
     catch{if(stillCurrent())frame.fieldKey=undefined;continue;}
     if(!stillCurrent())return;
     const readEnd=performance.now();
     for(let at=0;at<bytes.length;at+=4){const r=bytes[at];bytes[at]=bytes[at+2];bytes[at+2]=r;}
     const url=URL.createObjectURL(wallpaperBitmap(w,h,bytes,frame.debug));pendingUrls.add(url);
     const image=new Image();image.src=url;
     try{await image.decode();}catch{frame.fieldKey=undefined;continue;}
     if(!stillCurrent())return;
     document.documentElement.style.setProperty('--scene-text-frame-size',width+'px '+height+'px');
     const previous=frame.url;frame.url=url;pendingUrls.delete(url);if(previous)retireBitmap(previous);
     for(const [host] of hosts){const consumer=consumers.get(host);if(consumer)syncDocumentFrame(host,consumer);}
     if(frame.field){
      performance.clearMeasures('spatial-field-publication');
      performance.measure('spatial-field-publication',{start,end:performance.now(),detail:{width:w,height:h,attachment:0,readMs:readEnd-start,decodeMs:performance.now()-readEnd}});
     }
    }
    frame.texture.value=target.textures[0];
   }
   requestPaint();
  }catch{/* Keep the last valid source publication. */}
  finally{for(const url of pendingUrls)URL.revokeObjectURL(url);running=false;if(pending)schedule();}
 }
 return {
  refresh,
  reset(image?:string){sourceImage=fieldSource.image=image;clear(!!uniforms.image.value);refresh();},
  resize(w:number,h:number){if(w!==width||h!==height){width=fieldSource.width=w;height=fieldSource.height=h;clear(true);refresh();}},
  dispose(){closed=true;if(colorFieldSource===fieldSource){colorFieldSource=undefined;notifyColorFields();}smoothingInvalidations.delete(invalidateRaw);listeners.delete(demand);previewListeners.delete(previewChanged);stopCenter();stopCarrier();quickCapture.dispose();clear();painter.dispose();},
 };
}
