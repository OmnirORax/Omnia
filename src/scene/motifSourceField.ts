import * as THREE from 'three';
import {imagePixelInkGLSL,type ImagePixelInk} from '../properties/imagePixelInk.ts';
import type {MotifCopyMode,MotifExtent,MotifMask,MotifPoint,MotifTuning,PixelMotifs} from '../properties/pixelMotifs.ts';
import type {ScreenTextBounds} from '../text/visibleTextCenter.ts';
import {layoutMotifField,rasterMotifSelection} from './motifMapper.ts';

export type MotifSourceFrame={
 mapped:boolean;pattern:boolean;debug:boolean;scale:number;centered:boolean;layered:boolean;
 extent:MotifExtent;pitch:number;fit:boolean;ink?:ImagePixelInk;baseInk?:ImagePixelInk;motifs?:PixelMotifs;
 copies?:{mode:MotifCopyMode;tuning:MotifTuning;carrier:boolean};layout?:PixelMotifs;
};

/** Source selection only. Both variants enter the same AC field resolver. */
export function createMotifSourceField(){
 const uniforms={
  imagePixelInk:{value:null as THREE.Texture|null},baseImagePixelInk:{value:null as THREE.Texture|null},
  imagePixelAbsoluteSaturation:{value:1},imagePixelScale:{value:1},
  imagePixelCentered:{value:false},imagePixelLayered:{value:false},
  imageTextBounds:{value:new THREE.Vector4(0,0,1,1)},motifMapped:{value:false},motifPattern:{value:false},motifDebug:{value:false},
  motifRepeat:{value:new THREE.Vector2()},motifPitch:{value:1},
  motifCount:{value:0},motifSize:{value:new THREE.Vector2(1,1)},motifGridSize:{value:new THREE.Vector2(1,1)},
  motifPatches:{value:new THREE.DataTexture(new Float32Array(8),1,2,THREE.RGBAFormat,THREE.FloatType)},
  motifRegion:{value:null as THREE.DataTexture|null},hasMotifRegion:{value:false},
 };
 const u=uniforms;
 u.motifPatches.value.needsUpdate=true;
 let rasterizedRegion:readonly MotifPoint[]|undefined,rasterizedMask:MotifMask|undefined,previousMotifs:PixelMotifs|undefined;
 return {uniforms,configure(frame:MotifSourceFrame,sourceImage:string|undefined,aspect:number,bounds:ScreenTextBounds,textCarrier:Uint8Array|undefined,geometryChanged:boolean){
  u.motifMapped.value=frame.mapped;u.motifPattern.value=frame.pattern;u.motifDebug.value=frame.debug;
  u.imagePixelInk.value=frame.ink?.texture??null;u.baseImagePixelInk.value=frame.baseInk?.texture??frame.ink?.texture??null;
  if(!frame.pattern){u.motifCount.value=0;return;}
  u.imagePixelScale.value=frame.scale;u.imagePixelCentered.value=frame.centered;u.imagePixelLayered.value=frame.layered;
  u.imageTextBounds.value.set(bounds.left,1-bounds.bottom,bounds.right,1-bounds.top);
  u.motifRepeat.value.set(Number(frame.extent.includes('x')),Number(frame.extent.includes('y')));u.motifPitch.value=frame.pitch;
  const source=frame.motifs?.image===undefined||frame.motifs.image===sourceImage?frame.motifs:undefined;
  let motifs=source;
  if(source&&(frame.fit||frame.copies)){
   if(!frame.layout||geometryChanged)frame.layout=layoutMotifField(source,{
    aspect:frame.fit?aspect:undefined,unlimited:frame.fit&&!!frame.copies,screen:frame.copies?.carrier?textCarrier:undefined,
    mode:frame.copies?.mode??'adaptive',tuning:frame.copies?.tuning??{limit:0},scale:frame.scale*frame.pitch,extent:frame.extent,
   });
   motifs=frame.layout;
  }else frame.layout=undefined;
  u.motifCount.value=motifs?.patches.length??0;
  const polygon=motifs?.polygon,mask=motifs?.mask;
  u.hasMotifRegion.value=!!(polygon||mask);
  if((polygon||mask)&&(polygon!==rasterizedRegion||mask!==rasterizedMask)){
   const size=512,data=rasterMotifSelection(size,size,undefined,polygon,mask);
   u.motifRegion.value??=new THREE.DataTexture(data,size,size,THREE.RedFormat);
   u.motifRegion.value.image.data=data;u.motifRegion.value.needsUpdate=true;
   rasterizedRegion=polygon;rasterizedMask=mask;
  }
  if(motifs&&motifs!==previousMotifs){
   u.motifGridSize.value.set(motifs.fill?.width??1,motifs.fill?.height??1);u.motifSize.value.set(...motifs.size);
   const count=motifs.patches.length;
   if(u.motifPatches.value.image.width!==count){
    u.motifPatches.value.dispose();u.motifPatches.value=new THREE.DataTexture(new Float32Array(count*8),count,2,THREE.RGBAFormat,THREE.FloatType);
   }
   const data=u.motifPatches.value.image.data!;
   motifs.patches.forEach(({source,x,y,scale},index)=>{data.set(source,index*4);data.set([x,y,scale??1],(count+index)*4);});
   u.motifPatches.value.needsUpdate=true;
  }
  previousMotifs=motifs;
 },dispose(){u.motifRegion.value?.dispose();u.motifPatches.value.dispose();}};
}

export const motifSourceGLSL=`${imagePixelInkGLSL}
 uniform sampler2D baseImagePixelInk;
 uniform float imagePixelScale,motifPitch;
 uniform bool imagePixelCentered,imagePixelLayered,motifMapped,motifPattern,motifDebug;
 uniform vec4 imageTextBounds;
 uniform vec2 motifRepeat,motifSize,motifGridSize;
 uniform int motifCount;
 uniform highp sampler2D motifPatches;
 uniform sampler2D motifRegion;
 uniform bool hasMotifRegion;
 struct MotifSource{vec3 raw;vec3 mapped;float coverage;};
 MotifSource emptyMotif(){return MotifSource(vec3(0.0),vec3(0.0),0.0);}
 MotifSource motifPixel(vec4 texel,vec2 uv,bool selectedOnly){
  vec3 original=displayColour(texel.rgb),raw=displayColour(colourWallpaperPixel(texel.rgb));
  vec4 mapped=mapMotifPixel(vec4(original,texel.a),raw,uv,motifGridSize,selectedOnly);
  return MotifSource(raw,mapped.rgb,mapped.a);
 }
 MotifSource sampleMotifs(vec2 screenUV){
  vec2 cover=wallpaperCover();
  vec2 tile=(vec2(screenUV.x,1.0-screenUV.y)-.5)*cover/imagePixelScale;
  vec2 dx=dFdx(vec2(tile.x,-tile.y)),dy=dFdy(vec2(tile.x,-tile.y));
  tile=mod(tile+motifSize*.5,motifSize);
  if(imagePixelCentered){
   vec2 point=(screenUV-.5)/(imagePixelScale*motifPitch)+.5;
   dx=dFdx(point*motifSize);dy=dFdy(point*motifSize);
   point=mix(point,fract(point),motifRepeat);
   tile=vec2(point.x,1.0-point.y)*motifSize;
   if(any(lessThan(point,vec2(0.0)))||any(greaterThanEqual(point,vec2(1.0))))return emptyMotif();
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
    MotifSource ink=motifPixel(textureGrad(image,vec2(uv.x,1.0-uv.y),dx/destination.z,dy/destination.z),uv,true);
    if(ink.coverage>0.0)return ink;
   }
   if(imagePixelLayered)continue;
   // Extend the closest patch into spaces left by packing irregular rectangles.
   vec2 edge=clamp(p,vec2(0.0),sourceRect.zw),offset=(p-edge)/cover;
   float distanceSquared=dot(offset,offset);
   if(distanceSquared<nearest){nearest=distanceSquared;uv=sourceRect.xy+min(edge,sourceRect.zw*.9999);}
  }
  if(imagePixelLayered)return emptyMotif();
  return motifPixel(textureGrad(image,vec2(uv.x,1.0-uv.y),dx,dy),uv,false);
 }
 MotifSource selectMotifSource(vec2 screenUV,vec3 raw){
  MotifSource base=MotifSource(raw,motifMapped?mapImagePixelFrom(raw,baseImagePixelInk):raw,1.0);
  if(!motifPattern)return base;
  vec2 uv=screenUV;
  if(imagePixelCentered&&!motifDebug){
   uv=(screenUV-imageTextBounds.xy)/max(imageTextBounds.zw-imageTextBounds.xy,vec2(.00001));
   if(any(lessThan(uv,vec2(0.0)))||any(greaterThanEqual(uv,vec2(1.0))))return base;
  }
  MotifSource selected=emptyMotif();
  if(motifCount>0)selected=sampleMotifs(uv);
  else if(!imagePixelLayered){
   vec3 sampled=displayColour(sampleWallpaper(fract((uv-.5)/imagePixelScale+.5)));
   selected=MotifSource(sampled,motifMapped?mapImagePixelFrom(sampled,baseImagePixelInk):sampled,1.0);
  }
  if(selected.coverage>0.0||motifDebug)return selected;
  return base;
 }
`;
