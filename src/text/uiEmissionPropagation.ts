import {emitterNeutralFilter} from './uiEmissionFilter.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {acSourceInkGLSL,acMaterialInkGLSL,acConditionalSaturationGLSL} from '../properties/acSourceInk.ts';
import {acEdgeContrastGLSL} from '../properties/uiEdgeContrast.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import {imagePixelInnerEdgeGLSL} from '../properties/imagePixelContour.ts';
import {acHueSourceGLSL,acHueShift,uiEmissionMathGLSL,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,type ACGlowSettings} from '../properties/uiEmission.ts';
import {createACGpuPropagation,supportsACGpu,type ACGpuField} from './uiEmissionGpuPropagation.ts';
import {createACPreview} from './uiEmissionPreview.ts';
import type {createDocumentColorComposite} from './documentColorComposite.ts';

export type ACPropagationInput=Pick<ReturnType<typeof createDocumentColorComposite>['uniforms'],
 'mask'|'baseFill'|'emissionFill'|'baseContour'|'filledMask'|'hasFilledMask'|'fixedGlow'|'fixedColor'|'surface'|'maskBounds'|'backdropSize'|
 'core'|'acTextEffect'|'acNeutralEdges'|'acNeutralBlackOnly'|'acNeutralNoGlow'|'acNeutralThreshold'|'acContourRevision'|'documentBoldStroke'|'acRawSource'|'acEmissionMaterial'|'acFillMaterial'|'acCoreOffsets'|'acCoreSaturationConditional'|'acFillBlackOnly'|'acEdgeExcludeBW'>;
type Kind='joint'|'coverage'|'color';
type Result={field:Float32Array;uniformField:Float32Array|null;coverageField:Float32Array|null};
type Job={w:number;h:number;kind:Kind;ratio:number;settings:ACGlowSettings;sample:()=>Promise<Uint8Array>;gpu?:(reuse?:ACGpuField)=>ACGpuField|undefined};
type Field={key:string;compatible:string;field:THREE.Texture;uniform:THREE.Texture|null;gpu?:ACGpuField};
const SETTLE_MS=120;

// One serial worker, not a worker per window. Stale queued jobs never sample
// the GPU or run an FFT. The currently running job may finish naturally.
let worker:Worker|undefined,serial=0;
let queue=Promise.resolve();
function bake(job:Job,valid:()=>boolean):Promise<Result|undefined>{
 const work=queue.then(async()=>{
  if(!valid())return;
  const raw=await job.sample();if(!valid())return;
  worker??=new Worker(new URL('../scene/uiEmissionPropagation.worker.mjs',import.meta.url),{type:'module'});
  const active=worker,id=++serial;
  return new Promise<Result>((resolve,reject)=>{
   active.onmessage=({data})=>{if(data.id!==id)return;data.error?reject(Error(data.error)):resolve(data as Result);};
   active.onerror=e=>{active.terminate();if(worker===active)worker=undefined;reject(Error(e.message||'AC propagation worker failed'));};
   active.postMessage({id,raw,w:job.w,h:job.h,kind:job.kind,ratio:job.ratio,settings:job.settings},[raw.buffer as ArrayBuffer]);
  });
 });
 queue=work.then(()=>{},()=>{});return work;
}
function texture(data:Float32Array,w:number,h:number,scalar:boolean,linear:boolean,coverage?:Float32Array|null){
 const values=new Float32Array(w*h*(scalar?1:4));
 for(let i=0;i<w*h;i++){
  if(scalar)values[i]=data[i*3];
  else{values[i*4]=data[i*3];values[i*4+1]=data[i*3+1];values[i*4+2]=data[i*3+2];values[i*4+3]=coverage?.[i]??1;}
 }
 const t=new THREE.DataTexture(values,w,h,scalar?THREE.RedFormat:THREE.RGBAFormat,THREE.FloatType);
 t.minFilter=t.magFilter=linear?THREE.LinearFilter:THREE.NearestFilter;t.needsUpdate=true;return t;
}
function disposeField(field?:Field){if(field?.gpu)field.gpu.dispose();else{field?.field.dispose();field?.uniform?.dispose();}}
function createCache(renderer:THREE.WebGLRenderer,notify:()=>void){
 let wanted='',lastEffect='',generation=0,current:Field|undefined,timer:ReturnType<typeof setTimeout>|undefined,closed=false;
 return {
  request(key:string,compatible:string,job:Job,delay=0,effect=key){
   if(closed||wanted===key)return;
   wanted=key;const g=++generation;clearTimeout(timer);
   const changedEffect=lastEffect!==effect;lastEffect=effect;
   if(current?.key===key)return;
   const valid=()=>!closed&&g===generation;
   const run=(inRender=false)=>{
    timer=undefined;if(!valid())return;
    if(job.gpu){
     const result=job.gpu(current?.gpu);
     if(result){
      if(current?.gpu!==result)disposeField(current);
      current={key,compatible,field:result.field,uniform:result.uniform,gpu:result};
      if(!inRender)notify();
      return;
     }
     // GPU failure may have partially overwritten a recycled output target.
     if(current?.gpu){disposeField(current);current=undefined;}
    }
    void bake(job,valid).then(result=>{
     if(!result||!valid())return;
     const linear=renderer.extensions.has('OES_texture_float_linear');
     const next={key,compatible,field:texture(result.field,job.w,job.h,job.kind==='coverage',linear,result.coverageField),
      uniform:result.uniformField?texture(result.uniformField,job.w,job.h,false,linear):null};
     disposeField(current);current=next;notify();
    }).catch(error=>{if(valid())console.warn('AC emission bake failed',error);});
   };
   // Source/kernel parameter changes can render the final GPU field now.
   // Position and glyph-only changes preserve the motion/typing policy.
   if(job.gpu&&changedEffect)run(true);
   else if(delay)timer=setTimeout(()=>run(),delay);
   else run(true);
  },
  read(compatible:string){return current?.compatible===compatible?current:undefined;},
  clear(){clearTimeout(timer);wanted=lastEffect='';generation++;disposeField(current);current=undefined;},
  dispose(){closed=true;clearTimeout(timer);generation++;disposeField(current);current=undefined;},
 };
}
type Cache=ReturnType<typeof createCache>;
type Sample={kind:Kind;w:number;h:number;mask:THREE.Texture;filled:THREE.Texture|null;contour:THREE.Texture|null;neutralBackground:THREE.Texture|null;fill:THREE.Texture;origin:THREE.Vector2;extent:THREE.Vector2;fieldSize:THREE.Vector2;fixed:boolean;fixedColor:THREE.Vector3;documentBold:boolean;hueOnly:boolean;hueShift:number;neutralThreshold:number;blackOnly:boolean;excludeNeutral:boolean;neutralContour:boolean;glowBlackOnly:boolean;glowThreshold:number;glowSourceFilter:boolean;rawSource:boolean;material:THREE.Vector4;coreCoupled:boolean;saturationOffset:number;saturationConditional:boolean;saturationCutoff:number;saturationBlackOnly:boolean;excludeSaturationBW:boolean};
const samplers=new WeakMap<THREE.WebGLRenderer,ReturnType<typeof createSampler>>();
function createSampler(renderer:THREE.WebGLRenderer){
 const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const uniforms={rawSource:{value:false},sourceMaterial:{value:new THREE.Vector4(1,0,1,0)},mask:{value:null as THREE.Texture|null},filled:{value:null as THREE.Texture|null},contour:{value:null as THREE.Texture|null},useContour:{value:false},neutralOnly:{value:false},neutralContour:{value:false},blackOnly:{value:false},glowBlackOnly:{value:false},glowThreshold:{value:.09},glowSourceFilter:{value:false},excludeNeutral:{value:false},neutralThreshold:{value:.5},neutralBackground:{value:null as THREE.Texture|null},fill:{value:null as THREE.Texture|null},
  origin:{value:new THREE.Vector2()},extent:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2()},
  useFixedColor:{value:false},fixedColor:{value:new THREE.Vector3()},documentBold:{value:false},hasFilled:{value:false},hueOnly:{value:false},hueShift:{value:0},kind:{value:0},coreCoupled:{value:false},saturationOffset:{value:0},saturationConditional:{value:false},saturationCutoff:{value:0},saturationBlackOnly:{value:false},excludeSaturationBW:{value:false}};
 const material=new THREE.RawShaderMaterial({uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,
  fragmentShader:`
  precision highp float;precision highp sampler2D;
  uniform sampler2D mask,filled,fill,contour,neutralBackground;uniform vec2 origin,extent,fieldSize;
  uniform bool rawSource,useFixedColor,documentBold,hasFilled,hueOnly,useContour,neutralOnly,neutralContour,blackOnly,glowBlackOnly,glowSourceFilter,excludeNeutral,coreCoupled,saturationConditional,saturationBlackOnly,excludeSaturationBW;uniform vec4 sourceMaterial;uniform float glowThreshold;uniform vec3 fixedColor;uniform int kind;uniform float hueShift,neutralThreshold,saturationOffset,saturationCutoff;
  in vec2 vUv;out vec4 outColor;
  ${acHueSourceGLSL}
  ${SCENE_COLOR_SPACE_GLSL}
  ${uiEmissionMathGLSL}
  ${acSourceInkGLSL}
  ${acEdgeContrastGLSL}
  ${acMaterialInkGLSL}
  ${acConditionalSaturationGLSL}
  ${imagePixelInnerEdgeGLSL}
  float glyphCoverageAt(vec2 uv){
   if(any(lessThan(uv,vec2(0.0)))||any(greaterThanEqual(uv,vec2(1.0))))return 0.0;
   vec4 m=textureLod(mask,uv,0.0);
   float extra=(1.0-m.r)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY});
   float a=documentBold?m.r+extra*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:m.r;
   return hasFilled?textureLod(filled,uv,0.0).a:a;
  }
  vec2 backdropUVAt(vec2 glyphUV){
   vec2 screen=origin+vec2(glyphUV.x,1.0-glyphUV.y)*extent;
   vec2 uv=fract(screen/fieldSize);uv.y=1.0-uv.y;return uv;
  }
  float conditionalEdgeSaturationDelta(vec3 ink,vec2 glyphUV){
   float threshold=abs(saturationOffset),saturation=edgeHSV(ink).y;
   if(!saturationConditional||threshold<=0.0)return 0.0;
   vec2 step=1.0/vec2(textureSize(mask,0));
   float minDifference=1e6,maxDifference=-1e6;bool hasOuter=false,enteredRange=false;
   for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    if(x==0&&y==0)continue;
    vec2 neighborUV=glyphUV+vec2(float(x),float(y))*step;
    if(glyphCoverageAt(neighborUV)>0.0)continue;
    float difference=saturation-edgeHSV(texture(fill,backdropUVAt(neighborUV)).rgb).y;
    minDifference=min(minDifference,difference);maxDifference=max(maxDifference,difference);
    hasOuter=true;enteredRange=enteredRange||abs(difference)<=threshold;
   }
   return hasOuter?acConditionalSaturationDelta(saturation,minDifference,maxDifference,threshold,saturationOffset>0.0,enteredRange):0.0;
  }
  vec3 conditionalInk(vec3 ink,vec3 raw,vec2 glyphUV){
   bool neutral=uiNeutralEffect(raw,saturationCutoff>0.0?saturationCutoff:.09,saturationBlackOnly);
   if(excludeSaturationBW&&neutral)return ink;
   if(neutral&&saturationCutoff>0.0)return acOffsetInk(ink,raw,vec2(saturationOffset,0.0),true);
   float correction=conditionalEdgeSaturationDelta(ink,glyphUV);
   vec3 hsv=edgeHSV(ink);
   if(hsv.y==0.0&&correction!=0.0)hsv.x=edgeHSV(raw).x;
   hsv.y=clamp(hsv.y+correction,0.0,1.0);
   return edgeRGB(hsv);
  }
  vec3 sourceInk(vec3 rgb,vec2 glyphUV){
   vec3 ink=rawSource?acSourceInk(rgb,sourceMaterial,glowBlackOnly):rgb;
   if(coreCoupled&&rawSource&&saturationOffset!=0.0){
    bool neutral=uiNeutralEffect(rgb,saturationCutoff>0.0?saturationCutoff:.09,saturationBlackOnly);
    if(!(excludeSaturationBW&&neutral))ink=saturationConditional?conditionalInk(ink,rgb,glyphUV):acOffsetInk(ink,rgb,vec2(saturationOffset,0.0),neutral&&saturationCutoff>0.0);
   }
   return ink;
  }
  void main(){
   if(kind==2){outColor=vec4(acHueSource(sourceInk(texture(fill,vUv).rgb,vUv),hueOnly,hueShift),1.0);return;}
   vec4 m=textureLod(mask,vUv,0.0);
   float nativeCover=m.r,extra=(1.0-nativeCover)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY});
   float a=documentBold?nativeCover+extra*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:nativeCover;
   if(hasFilled)a=textureLod(filled,vUv,0.0).a;
   if(documentBold&&extra>0.0&&nativeCover<.5&&a>.45){
    vec2 step=1.0/vec2(textureSize(mask,0)),dx=vec2(step.x,0.0),dy=vec2(0.0,step.y);
    float ax=min(textureLod(mask,vUv-dx,0.0).r,textureLod(mask,vUv+dx,0.0).r);
    float ay=min(textureLod(mask,vUv-dy,0.0).r,textureLod(mask,vUv+dy,0.0).r);
    a=mix(a,min(a,max(nativeCover,.45)),smoothstep(.1,.25,max(ax,ay)));
   }
   vec2 screen=origin+vec2(vUv.x,1.0-vUv.y)*extent;
   vec2 uv=fract(screen/fieldSize);uv.y=1.0-uv.y;
   vec3 neutralRGB=neutralOnly?texture(neutralBackground,uv).rgb:vec3(0.0);
   bool neutral=neutralContour&&uiNeutralEffect(neutralRGB,neutralThreshold,blackOnly);
   vec3 rawInk=vec3(0.0);
   if(excludeNeutral&&glowSourceFilter)rawInk=texture(fill,uv).rgb;
   bool glowNeutral=excludeNeutral&&uiNeutralEffect(glowSourceFilter?rawInk:neutralRGB,glowThreshold,glowBlackOnly);
   if(glowNeutral){outColor=vec4(0.0);return;}
   if(useContour&&(!neutralContour||neutral))a=clamp(imagePixelInnerEdge(nativeCover,textureLod(contour,vUv,0.0).r)+extra*(documentBold?.5:1.0),0.0,1.0);
   if(a<=0.0){outColor=vec4(0.0);return;}
   if(kind==1){outColor=vec4(1.0,1.0,1.0,a);return;}
   vec3 ink=useFixedColor?(coreCoupled&&saturationConditional?conditionalInk(fixedColor,fixedColor,vUv):fixedColor):sourceInk(excludeNeutral&&glowSourceFilter?rawInk:texture(fill,uv).rgb,vUv);
   outColor=vec4(acHueSource(ink,hueOnly,hueShift),a);
  }`});
 const quad=new FullScreenQuad(material);
 // The old CPU path and the GPU path start with the identical RGBA8 sample.
 // Quantization, glyph geometry and source selection therefore remain unchanged.
 function drawSource(s:Sample){
  target.setSize(s.w,s.h);
  uniforms.mask.value=s.mask;uniforms.filled.value=s.filled;uniforms.fill.value=s.fill;uniforms.contour.value=s.contour;uniforms.useContour.value=!!s.contour;uniforms.neutralOnly.value=!!s.neutralBackground;uniforms.neutralContour.value=s.neutralContour;uniforms.blackOnly.value=s.blackOnly;uniforms.glowBlackOnly.value=s.glowBlackOnly;uniforms.glowThreshold.value=s.glowThreshold;uniforms.glowSourceFilter.value=s.glowSourceFilter;uniforms.excludeNeutral.value=s.excludeNeutral;uniforms.neutralThreshold.value=s.neutralThreshold;uniforms.neutralBackground.value=s.neutralBackground??s.fill;
  uniforms.origin.value.copy(s.origin);uniforms.extent.value.copy(s.extent);uniforms.fieldSize.value.copy(s.fieldSize);
  uniforms.useFixedColor.value=s.fixed;uniforms.fixedColor.value.copy(s.fixedColor);uniforms.documentBold.value=s.documentBold;
  uniforms.rawSource.value=s.rawSource;uniforms.sourceMaterial.value.copy(s.material);uniforms.hasFilled.value=!!s.filled;uniforms.hueOnly.value=s.hueOnly;uniforms.hueShift.value=s.hueShift;uniforms.kind.value=s.kind==='joint'?0:s.kind==='coverage'?1:2;
  uniforms.coreCoupled.value=s.coreCoupled;uniforms.saturationOffset.value=s.saturationOffset;uniforms.saturationConditional.value=s.saturationConditional;uniforms.saturationCutoff.value=s.saturationCutoff;uniforms.saturationBlackOnly.value=s.saturationBlackOnly;uniforms.excludeSaturationBW.value=s.excludeSaturationBW;
  const old=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}finally{renderer.setRenderTarget(old);}
  return target.texture;
 }
 let gpu:ReturnType<typeof createACGpuPropagation>|undefined;
 // Retain a diagnostic path to the original CPU reference, without
 // introducing another saved preference or changing propagation modes.
 let gpuEnabled=!['accpu','v3cpu'].some(key=>new URLSearchParams(location.search).has(key))&&supportsACGpu(renderer);
 return {users:0,running:0,
  get gpuEnabled(){return gpuEnabled;},
  gpu(s:Sample,ratio:number,settings:ACGlowSettings,reuse?:ACGpuField){
   if(!gpuEnabled)return;
   try{
    gpu??=createACGpuPropagation(renderer);
    return gpu.convolve(drawSource(s),s.w,s.h,s.kind,ratio,settings,reuse);
   }catch(error){
    gpuEnabled=false;gpu?.dispose();gpu=undefined;
    console.warn('AC GPU propagation unavailable; retaining CPU reference',error);
   }
  },
  async sample(s:Sample){
   this.running++;
   try{
    drawSource(s);
    const bytes=new Uint8Array(s.w*s.h*4);
    await renderer.readRenderTargetPixelsAsync(target,0,0,s.w,s.h,bytes);
    return bytes;
   }finally{this.running--;if(!this.running&&!this.users)this.dispose();}
  },
  dispose(){if(this.running||this.users)return;gpu?.dispose();target.dispose();material.dispose();quad.dispose();if(samplers.get(renderer)===this)samplers.delete(renderer);},
 };
}
type SharedColor={cache:Cache;listeners:Set<()=>void>};
const colors=new WeakMap<THREE.WebGLRenderer,Map<string,SharedColor>>();
function leaseColor(renderer:THREE.WebGLRenderer,key:string,notify:()=>void){
 let map=colors.get(renderer);if(!map){map=new Map();colors.set(renderer,map);}
 let entry=map.get(key);
 if(!entry){const listeners=new Set<()=>void>();entry={listeners,cache:createCache(renderer,()=>{for(const f of listeners)f();})};map.set(key,entry);}
 entry.listeners.add(notify);
 const owned=entry;
 return {key,cache:owned.cache,release(){owned.listeners.delete(notify);if(!owned.listeners.size){owned.cache.dispose();map.delete(key);}}};
}
const sourceKey=(s:ACGlowSettings)=>s.cap?[s.sourceMode??'rgb',acHueShift(s),true,s.stops,s.uniform]:[s.sourceMode??'rgb',acHueShift(s),false];
const kernelKey=(s:ACGlowSettings,ratio:number)=>[s.spread,s.distribution,ratio];

// Both alternatives implement the same contract. The separate backend owns
// a local coverage cache and leases a screen-wide color cache. The joint
// backend owns only a local RGB cache and never bakes during continuous motion.
export function createACGlyphPropagation(renderer:THREE.WebGLRenderer,notify:()=>void){
 let sampler=samplers.get(renderer);if(!sampler){sampler=createSampler(renderer);samplers.set(renderer,sampler);}
 sampler.users++;const owned=sampler;
 const joint=createCache(renderer,notify),coverage=createCache(renderer,notify);
 let preview:ReturnType<typeof createACPreview>|undefined,textureCoverage:Cache|undefined;
 let color:ReturnType<typeof leaseColor>|undefined,lastMode:ACGlowSettings['propagation']|undefined,lastPatternOnly=false;
 function clear(){joint.clear();coverage.clear();textureCoverage?.clear();color?.release();color=undefined;lastMode=undefined;lastPatternOnly=false;}
 return {clear,update(s:ACGlowSettings,ratio:number,revision:number,u:ACPropagationInput,allowPreview=true){
  const text=acTextEmissionEnabled(s),texture=acTextureGlowEnabled(s),patternOnly=texture&&!text;
  if(!text&&!texture)return;
  const mode=text&&filter.coreCoupled&&filter.saturationConditional&&filter.saturationOffset!==0?'joint':s.propagation;
  if(lastMode!==mode){clear();lastMode=mode;}
  if(patternOnly&&!lastPatternOnly){joint.clear();color?.release();color=undefined;}
  lastPatternOnly=patternOnly;
  const mask=u.mask.value,fill=u.emissionFill.value??u.baseFill.value;
  if(!fill)return;
  const {width:w,height:h}=mask.image;
  const fixed=u.fixedGlow.value,filled=u.hasFilledMask.value?u.filledMask.value:null;
  const origin=new THREE.Vector2(u.surface.value.x+u.maskBounds.value.x,u.surface.value.y+u.maskBounds.value.y);
  const extent=new THREE.Vector2(u.maskBounds.value.z,u.maskBounds.value.w),fieldSize=u.backdropSize.value.clone();
  const contour=u.acTextEffect.value===1?u.core.value:null;
  const filter=emitterNeutralFilter(s,u),excludeNeutral=filter.exclude;
  const neutralContour=!!contour&&u.acNeutralEdges.value;
  const neutralBackground=(neutralContour||excludeNeutral&&!filter.source)?u.baseContour.value:null;
  const neutralMode=neutralContour||excludeNeutral?[neutralContour?u.acNeutralThreshold.value:null,neutralContour?u.acNeutralBlackOnly.value:null,excludeNeutral,filter.source,filter.threshold,filter.blackOnly,excludeNeutral&&filter.source?[fill.uuid,revision]:null]:null;
  const neutralPosition=neutralMode?[origin.toArray(),extent.toArray(),fieldSize.toArray()]:null;
  const shape=JSON.stringify([neutralMode?[neutralBackground?.uuid,revision,neutralMode]:null,mask.uuid,mask.version,filled?.uuid,filled?.version,w,h,ratio,u.documentBoldStroke.value,contour?.uuid,contour?u.acContourRevision.value:null]);
  const carrierResponse=filter.coreCoupled?[filter.material.z,filter.saturationOffset,filter.saturationConditional,filter.saturationCutoff,filter.saturationBlackOnly,filter.excludeSaturationBW]:null;
  const source=fixed?['fixed',...u.fixedColor.value.toArray(),carrierResponse]:[fill.uuid,revision,u.acRawSource.value?[filter.material.toArray(),filter.blackOnly,carrierResponse]:null];
  const base={mask,filled,contour,neutralBackground,fill,origin,extent,fieldSize,fixed,fixedColor:u.fixedColor.value.clone(),documentBold:u.documentBoldStroke.value,hueOnly:s.sourceMode==='hue',hueShift:acHueShift(s),neutralThreshold:u.acNeutralThreshold.value,blackOnly:u.acNeutralBlackOnly.value,excludeNeutral,neutralContour,glowBlackOnly:filter.blackOnly,glowThreshold:filter.threshold,glowSourceFilter:filter.source,rawSource:u.acRawSource.value,material:filter.material,coreCoupled:filter.coreCoupled,saturationOffset:filter.saturationOffset,saturationConditional:filter.saturationConditional,saturationCutoff:filter.saturationCutoff,saturationBlackOnly:filter.saturationBlackOnly,excludeSaturationBW:filter.excludeSaturationBW};
  const job=(kind:Kind,width:number,height:number,scale:number,settings:ACGlowSettings=s):Job=>{
   const sample={...base,kind,w:width,h:height};
   return {w:width,h:height,kind,ratio:scale,settings,sample:()=>owned.sample(sample),
    gpu:owned.gpuEnabled?reuse=>owned.gpu(sample,scale,settings,reuse):undefined};
  };
  const textureSpread=acTextureSpread(s),textureSettings={...s,spread:textureSpread};
  const fallback=(coverageOnly=false)=>{if(!allowPreview)return;preview??=createACPreview(renderer);return preview.update(coverageOnly?textureSettings:s,ratio,revision,u,coverageOnly,texture?textureSpread:undefined);};
  // Separate emission and texture share a scalar field only when their
  // kernels match. A second scalar cache exists only for distinct radii.
  const textCoverage=text&&mode==='separate';
  const distinct=textCoverage&&texture&&textureSpread!==s.spread;
  const anchorCache=distinct?(textureCoverage??=createCache(renderer,notify)):coverage;
  const requestCoverage=(cache:Cache,settings:ACGlowSettings)=>{
   const key=JSON.stringify([shape,neutralPosition,kernelKey(settings,ratio)]);
   cache.request(key,key,job('coverage',w,h,ratio,settings),SETTLE_MS,JSON.stringify([kernelKey(settings,ratio),neutralMode]));
   return cache.read(key);
  };
  const g=textCoverage?requestCoverage(coverage,s):undefined;
  const anchor=texture?(textCoverage&&!distinct?g:requestCoverage(anchorCache,textureSettings)):undefined;
  if(!distinct&&textureCoverage){textureCoverage.dispose();textureCoverage=undefined;}
  const propagated=()=>{
   if(patternOnly)return anchor?{halo:anchor.field,uniform:null,color:null,colorUniform:null,levels:undefined,anchorLevels:undefined}:fallback(true);
   if(mode==='joint'){
    const compatible=JSON.stringify([shape,source,neutralPosition,kernelKey(s,ratio),sourceKey(s)]),key=JSON.stringify([shape,source,neutralPosition,fixed?null:origin.toArray(),fixed?null:fieldSize.toArray(),kernelKey(s,ratio),sourceKey(s)]);
    joint.request(key,compatible,job('joint',w,h,ratio),SETTLE_MS,JSON.stringify([source,kernelKey(s,ratio),sourceKey(s),neutralMode]));
    const j=joint.read(compatible);
    return j?{halo:j.field,uniform:j.uniform,color:null,colorUniform:null,levels:undefined,anchorLevels:undefined}:fallback();
   }
   if(fixed){color?.release();color=undefined;return g?{halo:g.field,uniform:null,color:null,colorUniform:null,levels:undefined,anchorLevels:undefined}:fallback();}
   const {width:cw,height:ch}=fill.image as {width:number;height:number};
   const scale=cw/fieldSize.x;
   const cKey=JSON.stringify([source,fieldSize.toArray(),cw,ch,kernelKey(s,scale),sourceKey(s)]);
   if(color?.key!==cKey){color?.release();color=leaseColor(renderer,cKey,notify);}
   color.cache.request(cKey,cKey,job('color',cw,ch,scale),SETTLE_MS);
   const c=color.cache.read(cKey);
   return g&&c?{halo:g.field,uniform:null,color:c.field,colorUniform:c.uniform,levels:undefined,anchorLevels:undefined}:fallback();
  };
  const result=propagated();
  if(!result)return;
  if(!texture)return {...result,anchor:null,anchorLevels:undefined};
  if(anchor)return {...result,anchor:anchor.field,anchorLevels:undefined};
  // The colored preview already carries scalar coverage in its alpha.
  // If RGB is final but coverage is pending, reuse the preview for coverage.
  const a=result.levels?result:fallback(true);
  return {...result,anchor:a?.halo??null,anchorLevels:a?.anchorLevels??a?.levels};
 },dispose(){preview?.dispose();joint.dispose();coverage.dispose();textureCoverage?.dispose();color?.release();owned.users--;owned.dispose();}};
}
