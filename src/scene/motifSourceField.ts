import * as THREE from 'three';
import type {MotifCopyMode,MotifExtent,MotifMask,MotifPoint,MotifTuning,PixelMotifs} from '../properties/pixelMotifs.ts';
import type {ScreenTextBounds} from '../text/visibleTextCenter.ts';
import {layoutMotifField,rasterMotifSelection} from './motifMapper.ts';

export type MotifSourceFrame={
 pattern:boolean;debug:boolean;scale:number;centered:boolean;layered:boolean;
 extent:MotifExtent;pitch:number;fit:boolean;motifs?:PixelMotifs;
 copies?:{mode:MotifCopyMode;tuning:MotifTuning;carrier:boolean};layout?:PixelMotifs;
};

/** Source selection only. Both variants enter the same AC field resolver. */
export function createMotifSourceField(){
 const uniforms={
  imagePixelScale:{value:1},imagePixelCentered:{value:false},imagePixelLayered:{value:false},
  imageTextBounds:{value:new THREE.Vector4(0,0,1,1)},motifPattern:{value:false},motifDebug:{value:false},
  motifRepeat:{value:new THREE.Vector2()},motifPitch:{value:1},
  motifCount:{value:0},motifSize:{value:new THREE.Vector2(1,1)},
  motifPatches:{value:new THREE.DataTexture(new Float32Array(8),1,2,THREE.RGBAFormat,THREE.FloatType)},
  motifRegion:{value:null as THREE.DataTexture|null},hasMotifRegion:{value:false},
 };
 const u=uniforms;
 u.motifPatches.value.needsUpdate=true;
 let rasterizedRegion:readonly MotifPoint[]|undefined,rasterizedMask:MotifMask|undefined,previousMotifs:PixelMotifs|undefined;
 return {uniforms,configure(frame:MotifSourceFrame,sourceImage:string|undefined,aspect:number,bounds:ScreenTextBounds,textCarrier:Uint8Array|undefined,geometryChanged:boolean,regionOnly=false){
  u.motifPattern.value=frame.pattern;u.motifDebug.value=frame.debug;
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
  if(!regionOnly&&motifs&&motifs!==previousMotifs){
   u.motifSize.value.set(...motifs.size);
   const count=motifs.patches.length;
   if(u.motifPatches.value.image.width!==count){
    u.motifPatches.value.dispose();u.motifPatches.value=new THREE.DataTexture(new Float32Array(count*8),count,2,THREE.RGBAFormat,THREE.FloatType);
   }
   const data=u.motifPatches.value.image.data!;
   motifs.patches.forEach(({source,x,y,scale},index)=>{data.set(source,index*4);data.set([x,y,scale??1],(count+index)*4);});
   u.motifPatches.value.needsUpdate=true;
  }
  previousMotifs=motifs;
 },uploadGeometryLayouts(layouts:readonly PixelMotifs[]){
  const width=1+Math.max(1,...layouts.map(layout=>layout.patches.length)),height=Math.max(2,layouts.length*2);
  if(u.motifPatches.value.image.width!==width||u.motifPatches.value.image.height!==height){u.motifPatches.value.dispose();u.motifPatches.value=new THREE.DataTexture(new Float32Array(width*height*4),width,height,THREE.RGBAFormat,THREE.FloatType);}
  const data=u.motifPatches.value.image.data!;
  layouts.forEach((layout,i)=>{const row=i*2*width*4;data.set([...layout.size,layout.patches.length,0],row);layout.patches.forEach(({source,x,y,scale},j)=>{data.set(source,row+(j+1)*4);data.set([x,y,scale??1,0],row+(width+j+1)*4);});});
  u.motifPatches.value.needsUpdate=true;
 },dispose(){u.motifRegion.value?.dispose();u.motifPatches.value.dispose();}};
}

export const motifSourceGLSL=" uniform float imagePixelScale,motifPitch;\n uniform bool imagePixelCentered,imagePixelLayered,motifPattern,motifDebug;\n uniform vec4 imageTextBounds;\n uniform vec2 motifRepeat,motifSize;\n uniform int motifCount;\n uniform highp sampler2D motifPatches;\n uniform sampler2D motifRegion;\n uniform bool hasMotifRegion;\n struct MotifSource{vec3 raw;float coverage;};\n MotifSource emptyMotif(){return MotifSource(vec3(0.0),0.0);}\n MotifSource motifPixel(vec4 texel){return MotifSource(displayColour(colourWallpaperPixel(texel.rgb)),texel.a);}\n MotifSource sampleMotifLayout(vec2 screenUV,vec2 layoutSize,int layoutCount,int layoutRow,int columnOffset){\n  vec2 cover=wallpaperCover();\n  vec2 tile=(vec2(screenUV.x,1.0-screenUV.y)-.5)*cover/imagePixelScale;\n  vec2 dx=dFdx(vec2(tile.x,-tile.y)),dy=dFdy(vec2(tile.x,-tile.y));\n  tile=mod(tile+layoutSize*.5,layoutSize);\n  if(imagePixelCentered){\n   vec2 point=(screenUV-.5)/(imagePixelScale*motifPitch)+.5;\n   dx=dFdx(point*layoutSize);dy=dFdy(point*layoutSize);\n   point=mix(point,fract(point),motifRepeat);\n   tile=vec2(point.x,1.0-point.y)*layoutSize;\n   if(any(lessThan(point,vec2(0.0)))||any(greaterThanEqual(point,vec2(1.0))))return emptyMotif();\n  }\n  vec2 uv=vec2(0.0);\n  float nearest=1e30;\n  for(int i=0;i<layoutCount;i++){\n   vec3 destination=texelFetch(motifPatches,ivec2(i+columnOffset,layoutRow+1),0).xyz;\n   vec2 p=(tile-destination.xy)/destination.z;\n   vec4 sourceRect=texelFetch(motifPatches,ivec2(i+columnOffset,layoutRow),0);\n   if(all(greaterThanEqual(p,vec2(0.0)))&&all(lessThan(p,sourceRect.zw))){\n    uv=sourceRect.xy+p;\n    if(!imagePixelLayered)break;\n    if(hasMotifRegion&&texture2D(motifRegion,uv).r<.5)continue;\n    MotifSource ink=motifPixel(textureGrad(image,vec2(uv.x,1.0-uv.y),dx/destination.z,dy/destination.z));\n    if(ink.coverage>0.0)return ink;\n   }\n   if(imagePixelLayered)continue;\n   // Extend the closest patch into spaces left by packing irregular rectangles.\n   vec2 edge=clamp(p,vec2(0.0),sourceRect.zw),offset=(p-edge)/cover;\n   float distanceSquared=dot(offset,offset);\n   if(distanceSquared<nearest){nearest=distanceSquared;uv=sourceRect.xy+min(edge,sourceRect.zw*.9999);}\n  }\n  if(imagePixelLayered)return emptyMotif();\n  return motifPixel(textureGrad(image,vec2(uv.x,1.0-uv.y),dx,dy));\n }\n MotifSource sampleMotifs(vec2 screenUV){return sampleMotifLayout(screenUV,motifSize,motifCount,0,0);}\n MotifSource selectMotifSource(vec2 screenUV,vec3 raw){\n  MotifSource base=MotifSource(raw,1.0);\n  if(!motifPattern)return base;\n  vec2 uv=screenUV;\n  if(imagePixelCentered&&!motifDebug){\n   uv=(screenUV-imageTextBounds.xy)/max(imageTextBounds.zw-imageTextBounds.xy,vec2(.00001));\n   if(any(lessThan(uv,vec2(0.0)))||any(greaterThanEqual(uv,vec2(1.0))))return base;\n  }\n  MotifSource selected=emptyMotif();\n  if(motifCount>0)selected=sampleMotifs(uv);\n  else if(!imagePixelLayered){\n   vec3 sampled=displayColour(sampleWallpaper(fract((uv-.5)/imagePixelScale+.5)));\n   selected=MotifSource(sampled,1.0);\n  }\n  if(selected.coverage>0.0||motifDebug)return selected;\n  return base;\n }";
