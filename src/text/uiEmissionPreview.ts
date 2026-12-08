import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex,sigmaToMipmapLod} from '../scene/mipmapTextGlow.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {v3PreviewProfile,V3_PREVIEW_LEVELS} from '../scene/uiEmissionPreview.mjs';
import {imagePixelInnerEdgeGLSL} from '../properties/imagePixelContour.ts';
import {v3HueSourceGLSL,v3EmissionInheritanceGLSL,v3HueShift,uiVisibleChromaticGLSL,type V3GlowSettings} from '../properties/uiEmission.ts';
import type {createDocumentColorComposite} from './documentColorComposite.ts';
type Composite=ReturnType<typeof createDocumentColorComposite>['uniforms'];
// A reduced-resolution GPU emitter image, not a propagated field. Mipmaps
// supply the interactive approximation. Position alone never rebakes it.
const PREVIEW_PIXELS=320_000;
export function createV3Preview(renderer:THREE.WebGLRenderer){
 const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,count:2,
  type:renderer.extensions.has('EXT_color_buffer_float')?THREE.HalfFloatType:THREE.UnsignedByteType,
  minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:true});
 for(const t of target.textures){t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;}
 const uniforms={
  mask:{value:null as THREE.Texture|null},filled:{value:null as THREE.Texture|null},contour:{value:null as THREE.Texture|null},useContour:{value:false},neutralOnly:{value:false},neutralThreshold:{value:.5},neutralBackground:{value:null as THREE.Texture|null},fill:{value:null as THREE.Texture|null},
  origin:{value:new THREE.Vector2()},extent:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2()},
  useFixedColor:{value:false},fixedColor:{value:new THREE.Vector3()},documentBold:{value:false},hasFilled:{value:false},hueOnly:{value:false},hueShift:{value:0},average:{value:false},
  capped:{value:false},gain:{value:1},uniformIntensity:{value:0},sourceLod:{value:0},coverageOnly:{value:false}};
 const material=new THREE.RawShaderMaterial({uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,
  fragmentShader:`
  precision highp float;precision highp sampler2D;
  uniform sampler2D mask,filled,fill,contour,neutralBackground;uniform vec2 origin,extent,fieldSize;
  uniform bool useFixedColor,documentBold,hasFilled,capped,hueOnly,useContour,coverageOnly,neutralOnly,average;
  uniform vec3 fixedColor;uniform float gain,uniformIntensity,sourceLod,hueShift,neutralThreshold;
  in vec2 vUv;layout(location=0) out vec4 proportional;layout(location=1) out vec4 unit;
  ${SCENE_COLOR_SPACE_GLSL}
  ${v3HueSourceGLSL}
  ${v3EmissionInheritanceGLSL}
  ${uiVisibleChromaticGLSL}
  ${imagePixelInnerEdgeGLSL}
  void main(){
   vec4 m=textureLod(mask,vUv,sourceLod);
   float a=documentBold?m.r+(1.0-m.r)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY})*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:m.r;
   if(hasFilled)a=textureLod(filled,vUv,0.0).a;
   vec2 screen=origin+vec2(vUv.x,1.0-vUv.y)*extent;
   vec2 uv=fract(screen/fieldSize);uv.y=1.0-uv.y;
   if(useContour&&(!neutralOnly||!uiVisibleChromatic(texture(neutralBackground,uv).rgb,neutralThreshold))){
    vec4 nativeInk=textureLod(mask,vUv,0.0);
    float extra=(1.0-nativeInk.r)*min(nativeInk.b,${MAX_EMBOLDEN_STROKE_OPACITY});
    a=clamp(imagePixelInnerEdge(nativeInk.r,textureLod(contour,vUv,0.0).r)+extra*(documentBold?.5:1.0),0.0,1.0);
   }
   if(a<=0.0){proportional=unit=vec4(0.0);return;}
   if(coverageOnly){proportional=unit=vec4(a);return;}
   vec3 rgb=linearColour(v3HueSource(useFixedColor?fixedColor:v3InheritedEmission(fill,uv,average),hueOnly,hueShift));
   float p=max(rgb.r,max(rgb.g,rgb.b));
   vec3 direction=p>0.0?rgb/p:vec3(1.0);
   proportional=vec4(a*(capped?direction*min(1.0,p*gain+uniformIntensity):rgb),a);
   unit=vec4(direction*a,a);
  }`});
 const quad=new FullScreenQuad(material);
 const levels=Array.from({length:V3_PREVIEW_LEVELS},()=>new THREE.Vector2());
 const anchorLevels=Array.from({length:V3_PREVIEW_LEVELS},()=>new THREE.Vector2());
 let previous='',previousProfile='',previousAnchorProfile='';
 function profileFor(spread:number,bias:number,ratio:number,width:number,height:number,output:THREE.Vector2[],previousKey:string){
  const key=JSON.stringify([spread,bias,ratio,width,height]);
  if(key!==previousKey){
   const profile=v3PreviewProfile(spread,bias,ratio),maxLod=Math.floor(Math.log2(Math.max(width,height)));
   for(let i=0;i<output.length;i++){
    const p=profile[i];output[i].set(p?sigmaToMipmapLod(p.radius*.5,maxLod):0,p?.weight??0);
   }
  }
  return key;
 }
 return {
  update(s:V3GlowSettings,ratio:number,revision:number,u:Composite,coverageOnly=false,anchorSpread?:number){
   const mask=u.mask.value,fill=u.baseFill.value;
   if(!fill)return;
   const {width:w,height:h}=mask.image;
   const scale=Math.min(1,1/ratio,Math.sqrt(PREVIEW_PIXELS/(w*h)));
   const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
   const previewRatio=ratio*width/w;
   const filled=u.hasFilledMask.value?u.filledMask.value:null,fixed=u.fixedGlow.value;
   const contour=u.v3TextEffect.value===1?u.core.value:null;
   const neutralBackground=contour&&u.v3NeutralEdges.value?u.baseContour.value:null;
   // Only conditional contour sampling depends on the wallpaper position in the preview.
   const neutralPosition=neutralBackground?[u.surface.value.x+u.maskBounds.value.x,u.surface.value.y+u.maskBounds.value.y,u.maskBounds.value.z,u.maskBounds.value.w,u.backdropSize.value.x,u.backdropSize.value.y]:null;
   const key=JSON.stringify([neutralBackground?[neutralBackground.uuid,revision,u.v3NeutralThreshold.value]:null,neutralPosition,contour?.uuid,contour?u.v3ContourRevision.value:null,mask.uuid,mask.version,filled?.uuid,filled?.version,width,height,ratio,u.documentBoldStroke.value,
    coverageOnly?'coverage':fixed?['fixed',...u.fixedColor.value.toArray()]:[fill.uuid,revision,s.inheritanceMode??'pixel'],coverageOnly?null:s.cap?s.stops:null,coverageOnly?null:s.cap?s.uniform:null,coverageOnly?null:s.cap,coverageOnly?null:s.sourceMode??'rgb',coverageOnly?null:v3HueShift(s)]);
   if(key!==previous){
    target.setSize(width,height);
    uniforms.mask.value=mask;uniforms.filled.value=filled;uniforms.fill.value=fill;uniforms.contour.value=contour;uniforms.useContour.value=!!contour;uniforms.neutralOnly.value=!!neutralBackground;uniforms.neutralThreshold.value=u.v3NeutralThreshold.value;uniforms.neutralBackground.value=neutralBackground??fill;
    uniforms.origin.value.set(u.surface.value.x+u.maskBounds.value.x,u.surface.value.y+u.maskBounds.value.y);
    uniforms.extent.value.set(u.maskBounds.value.z,u.maskBounds.value.w);uniforms.fieldSize.value.copy(u.backdropSize.value);
    uniforms.useFixedColor.value=fixed;uniforms.fixedColor.value.copy(u.fixedColor.value);
    uniforms.documentBold.value=u.documentBoldStroke.value;uniforms.hasFilled.value=!!filled;
    uniforms.coverageOnly.value=coverageOnly;uniforms.average.value=!coverageOnly&&!fixed&&s.inheritanceMode==='average';uniforms.hueOnly.value=s.sourceMode==='hue';uniforms.hueShift.value=v3HueShift(s);uniforms.capped.value=s.cap;uniforms.gain.value=2**s.stops;uniforms.uniformIntensity.value=s.uniform;uniforms.sourceLod.value=Math.log2(1/scale);
    const old=renderer.getRenderTarget();
    try{renderer.setRenderTarget(target);quad.render(renderer);}finally{renderer.setRenderTarget(old);}
    previous=key;
   }
   previousProfile=profileFor(s.spread,s.distribution,previewRatio,width,height,levels,previousProfile);
   if(anchorSpread!==undefined&&anchorSpread!==s.spread)
    previousAnchorProfile=profileFor(anchorSpread,s.distribution,previewRatio,width,height,anchorLevels,previousAnchorProfile);
   return {halo:target.textures[0],uniform:target.textures[1],color:null,colorUniform:null,levels,
    anchorLevels:anchorSpread===undefined?undefined:anchorSpread===s.spread?levels:anchorLevels};
  },
  dispose(){target.dispose();material.dispose();quad.dispose();},
 };
}
