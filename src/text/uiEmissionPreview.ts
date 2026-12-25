import {emitterNeutralFilter} from './uiEmissionFilter.ts';
import {acSourceInkGLSL,acMaterialInkGLSL} from '../properties/acSourceInk.ts';
import {acEdgeContrastGLSL} from '../properties/uiEdgeContrast.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex,sigmaToMipmapLod} from '../scene/mipmapTextGlow.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {acPreviewProfile,AC_PREVIEW_LEVELS} from '../scene/uiEmissionPreview.mjs';
import {imagePixelInnerEdgeGLSL} from '../properties/imagePixelContour.ts';
import {acHueSourceGLSL,acHueShift,acRawHueStrength,uiEmissionMathGLSL,type ACGlowSettings} from '../properties/uiEmission.ts';
import type {ACPropagationInput} from './uiEmissionPropagation.ts';
// A reduced-resolution GPU emitter image, not a propagated field. Mipmaps
// supply the interactive approximation. Position alone never rebakes it.
const PREVIEW_PIXELS=320_000;
export function createACPreview(renderer:THREE.WebGLRenderer){
 const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,count:2,
  type:renderer.extensions.has('EXT_color_buffer_float')?THREE.HalfFloatType:THREE.UnsignedByteType,
  minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:true});
 for(const t of target.textures){t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;}
 const uniforms={
  rawSource:{value:false},sourceMaterial:{value:new THREE.Vector4(1,0,1,0)},  mask:{value:null as THREE.Texture|null},filled:{value:null as THREE.Texture|null},contour:{value:null as THREE.Texture|null},useContour:{value:false},neutralOnly:{value:false},neutralContour:{value:false},blackOnly:{value:false},glowBlackOnly:{value:false},glowThreshold:{value:.09},glowSourceFilter:{value:false},excludeNeutral:{value:false},neutralThreshold:{value:.5},neutralBackground:{value:null as THREE.Texture|null},fill:{value:null as THREE.Texture|null},
  origin:{value:new THREE.Vector2()},extent:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2()},
  useFixedColor:{value:false},fixedColor:{value:new THREE.Vector3()},documentBold:{value:false},hasFilled:{value:false},hueOnly:{value:0},hueShift:{value:0},
  capped:{value:false},gain:{value:1},uniformIntensity:{value:0},sourceLod:{value:0},coverageOnly:{value:false},coreCoupled:{value:false},saturationOffset:{value:0},saturationCutoff:{value:0},saturationBlackOnly:{value:false},excludeSaturationBW:{value:false}};
 const material=new THREE.RawShaderMaterial({uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,
  fragmentShader:`
  precision highp float;precision highp sampler2D;
  uniform sampler2D mask,filled,fill,contour,neutralBackground;uniform vec2 origin,extent,fieldSize;
  uniform bool rawSource,useFixedColor,documentBold,hasFilled,capped,useContour,coverageOnly,neutralOnly,neutralContour,blackOnly,glowBlackOnly,glowSourceFilter,excludeNeutral,coreCoupled,saturationBlackOnly,excludeSaturationBW;uniform vec4 sourceMaterial;uniform float glowThreshold;
  uniform vec3 fixedColor;uniform float gain,uniformIntensity,sourceLod,hueOnly,hueShift,neutralThreshold,saturationOffset,saturationCutoff;
  in vec2 vUv;layout(location=0) out vec4 proportional;layout(location=1) out vec4 unit;
  ${SCENE_COLOR_SPACE_GLSL}
  ${acHueSourceGLSL}
  ${uiEmissionMathGLSL}
  ${acSourceInkGLSL}
  ${acEdgeContrastGLSL}
  ${acMaterialInkGLSL}
  ${imagePixelInnerEdgeGLSL}
  vec3 sourceInk(vec3 rgb){
   vec3 ink=rawSource?acSourceInk(rgb,sourceMaterial,glowBlackOnly):rgb;
   if(coreCoupled&&rawSource&&saturationOffset!=0.0){
    bool neutral=uiNeutralEffect(rgb,saturationCutoff>0.0?saturationCutoff:.09,saturationBlackOnly);
    if(!(excludeSaturationBW&&neutral))ink=acOffsetInk(ink,rgb,vec2(saturationOffset,0.0),neutral&&saturationCutoff>0.0);
   }
   return ink;
  }
  void main(){
   vec4 m=textureLod(mask,vUv,sourceLod);
   float a=documentBold?m.r+(1.0-m.r)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY})*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:m.r;
   if(hasFilled)a=textureLod(filled,vUv,0.0).a;
   vec2 screen=origin+vec2(vUv.x,1.0-vUv.y)*extent;
   vec2 uv=fract(screen/fieldSize);uv.y=1.0-uv.y;
   vec3 neutralRGB=neutralOnly?texture(neutralBackground,uv).rgb:vec3(0.0);
   bool neutral=neutralContour&&uiNeutralEffect(neutralRGB,neutralThreshold,blackOnly);
   vec3 rawInk=vec3(0.0);
   if(excludeNeutral&&glowSourceFilter)rawInk=texture(fill,uv).rgb;
   bool glowNeutral=excludeNeutral&&uiNeutralEffect(glowSourceFilter?rawInk:neutralRGB,glowThreshold,glowBlackOnly);
   if(glowNeutral){proportional=unit=vec4(0.0);return;}
   if(useContour&&(!neutralContour||neutral)){
    vec4 nativeInk=textureLod(mask,vUv,0.0);
    float extra=(1.0-nativeInk.r)*min(nativeInk.b,${MAX_EMBOLDEN_STROKE_OPACITY});
    a=clamp(imagePixelInnerEdge(nativeInk.r,textureLod(contour,vUv,0.0).r)+extra*(documentBold?.5:1.0),0.0,1.0);
   }
   if(a<=0.0){proportional=unit=vec4(0.0);return;}
   if(coverageOnly){proportional=unit=vec4(a);return;}
   vec3 ink=useFixedColor?fixedColor:(excludeNeutral&&glowSourceFilter?rawInk:texture(fill,uv).rgb);
   if(rawSource&&!useFixedColor)ink=sourceInk(ink);
   vec3 rgb=linearColour(acHueSource(ink,hueOnly,hueShift));
   float p=max(rgb.r,max(rgb.g,rgb.b));
   vec3 direction=p>0.0?rgb/p:vec3(1.0);
   proportional=vec4(a*(capped?direction*min(1.0,p*gain+uniformIntensity):rgb),a);
   unit=vec4(direction*a,a);
  }`});
 const quad=new FullScreenQuad(material);
 const levels=Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2());
 const anchorLevels=Array.from({length:AC_PREVIEW_LEVELS},()=>new THREE.Vector2());
 let previous='',previousProfile='',previousAnchorProfile='';
 function profileFor(spread:number,bias:number,ratio:number,width:number,height:number,output:THREE.Vector2[],previousKey:string){
  const key=JSON.stringify([spread,bias,ratio,width,height]);
  if(key!==previousKey){
   const profile=acPreviewProfile(spread,bias,ratio),maxLod=Math.floor(Math.log2(Math.max(width,height)));
   for(let i=0;i<output.length;i++){
    const p=profile[i];output[i].set(p?sigmaToMipmapLod(p.radius*.5,maxLod):0,p?.weight??0);
   }
  }
  return key;
 }
 return {
  update(s:ACGlowSettings,ratio:number,revision:number,u:ACPropagationInput,coverageOnly=false,anchorSpread?:number){
   const mask=u.mask.value,fill=u.emissionFill.value??u.baseFill.value;
   if(!fill)return;
   const {width:w,height:h}=mask.image;
   const scale=Math.min(1,1/ratio,Math.sqrt(PREVIEW_PIXELS/(w*h)));
   const width=Math.max(1,Math.floor(w*scale)),height=Math.max(1,Math.floor(h*scale));
   const previewRatio=ratio*width/w;
   const filled=u.hasFilledMask.value?u.filledMask.value:null,fixed=u.fixedGlow.value;
   const contour=u.acTextEffect.value===1?u.core.value:null;
   const filter=emitterNeutralFilter(s,u),excludeNeutral=filter.exclude;
   const neutralContour=!!contour&&u.acNeutralEdges.value;
   const neutralBackground=(neutralContour||excludeNeutral&&!filter.source)?u.baseContour.value:null;
   const neutralMode=neutralContour||excludeNeutral?[neutralContour?u.acNeutralThreshold.value:null,neutralContour?u.acNeutralBlackOnly.value:null,excludeNeutral,filter.source,filter.threshold,filter.blackOnly,excludeNeutral&&filter.source?[fill.uuid,revision]:null]:null;
   // Conditional contour or glow exclusion depends on the wallpaper position.
   const neutralPosition=neutralMode?[u.surface.value.x+u.maskBounds.value.x,u.surface.value.y+u.maskBounds.value.y,u.maskBounds.value.z,u.maskBounds.value.w,u.backdropSize.value.x,u.backdropSize.value.y]:null;
   const carrierResponse=filter.coreCoupled?[filter.material.z,filter.saturationOffset,filter.saturationCutoff,filter.saturationBlackOnly,filter.excludeSaturationBW]:null;
   const key=JSON.stringify([neutralMode?[neutralBackground?.uuid,revision,neutralMode]:null,neutralPosition,contour?.uuid,contour?u.acContourRevision.value:null,mask.uuid,mask.version,filled?.uuid,filled?.version,width,height,ratio,u.documentBoldStroke.value,
    coverageOnly?'coverage':fixed?['fixed',...u.fixedColor.value.toArray(),carrierResponse]:[fill.uuid,revision,u.acRawSource.value?[filter.material.toArray(),filter.blackOnly,carrierResponse]:null],coverageOnly?null:s.cap?s.stops:null,coverageOnly?null:s.cap?s.uniform:null,coverageOnly?null:s.cap,coverageOnly?null:s.sourceMode??'rgb',coverageOnly?null:acRawHueStrength(s),coverageOnly?null:acHueShift(s)]);
   if(key!==previous){
    target.setSize(width,height);
    uniforms.mask.value=mask;uniforms.filled.value=filled;uniforms.fill.value=fill;uniforms.contour.value=contour;uniforms.useContour.value=!!contour;uniforms.neutralOnly.value=!!neutralBackground;uniforms.neutralContour.value=neutralContour;uniforms.blackOnly.value=u.acNeutralBlackOnly.value;uniforms.glowBlackOnly.value=filter.blackOnly;uniforms.glowThreshold.value=filter.threshold;uniforms.glowSourceFilter.value=filter.source;uniforms.excludeNeutral.value=excludeNeutral;uniforms.neutralThreshold.value=u.acNeutralThreshold.value;uniforms.neutralBackground.value=neutralBackground??fill;
    uniforms.origin.value.set(u.surface.value.x+u.maskBounds.value.x,u.surface.value.y+u.maskBounds.value.y);
    uniforms.extent.value.set(u.maskBounds.value.z,u.maskBounds.value.w);uniforms.fieldSize.value.copy(u.backdropSize.value);
    uniforms.useFixedColor.value=fixed;uniforms.fixedColor.value.copy(u.fixedColor.value);
    uniforms.rawSource.value=u.acRawSource.value;uniforms.sourceMaterial.value.copy(filter.material);uniforms.documentBold.value=u.documentBoldStroke.value;uniforms.hasFilled.value=!!filled;
    uniforms.coreCoupled.value=filter.coreCoupled;uniforms.saturationOffset.value=filter.saturationOffset;uniforms.saturationCutoff.value=filter.saturationCutoff;uniforms.saturationBlackOnly.value=filter.saturationBlackOnly;uniforms.excludeSaturationBW.value=filter.excludeSaturationBW;
    uniforms.coverageOnly.value=coverageOnly;uniforms.hueOnly.value=acRawHueStrength(s);uniforms.hueShift.value=acHueShift(s);uniforms.capped.value=s.cap;uniforms.gain.value=2**s.stops;uniforms.uniformIntensity.value=s.uniform;uniforms.sourceLod.value=Math.log2(1/scale);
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
