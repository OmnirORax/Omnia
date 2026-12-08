import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';
import {imagePixelInnerEdgeGLSL} from '../properties/imagePixelContour.ts';
import {v3HueSourceGLSL,v3HueShift,uiVisibleChromaticGLSL,v3TextEmissionEnabled,v3TextureGlowEnabled,v3TextureSpread,type V3GlowSettings} from '../properties/uiEmission.ts';
import {createV3GpuPropagation,supportsV3Gpu,type V3GpuField} from './uiEmissionGpuPropagation.ts';
import {createV3Preview} from './uiEmissionPreview.ts';
import type {createDocumentColorComposite} from './documentColorComposite.ts';

export type V3PropagationInput=Pick<ReturnType<typeof createDocumentColorComposite>['uniforms'],
 'mask'|'baseFill'|'baseContour'|'filledMask'|'hasFilledMask'|'fixedGlow'|'fixedColor'|'surface'|'maskBounds'|'backdropSize'|
 'core'|'v3TextEffect'|'v3NeutralEdges'|'v3NeutralThreshold'|'v3ContourRevision'|'documentBoldStroke'>;
type Kind='joint'|'coverage'|'color';
type Result={field:Float32Array;uniformField:Float32Array|null;coverageField:Float32Array|null};
type Job={w:number;h:number;kind:Kind;ratio:number;settings:V3GlowSettings;sample:()=>Promise<Uint8Array>;gpu?:(reuse?:V3GpuField)=>V3GpuField|undefined};
type Field={key:string;compatible:string;field:THREE.Texture;uniform:THREE.Texture|null;gpu?:V3GpuField};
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
   active.onerror=e=>{active.terminate();if(worker===active)worker=undefined;reject(Error(e.message||'V3 propagation worker failed'));};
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
    }).catch(error=>{if(valid())console.warn('V3 emission bake failed',error);});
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
type Sample={kind:Kind;w:number;h:number;mask:THREE.Texture;filled:THREE.Texture|null;contour:THREE.Texture|null;neutralBackground:THREE.Texture|null;fill:THREE.Texture;origin:THREE.Vector2;extent:THREE.Vector2;fieldSize:THREE.Vector2;fixed:boolean;fixedColor:THREE.Vector3;documentBold:boolean;hueOnly:boolean;hueShift:number;neutralThreshold:number};
const samplers=new WeakMap<THREE.WebGLRenderer,ReturnType<typeof createSampler>>();
function createSampler(renderer:THREE.WebGLRenderer){
 const target=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const uniforms={mask:{value:null as THREE.Texture|null},filled:{value:null as THREE.Texture|null},contour:{value:null as THREE.Texture|null},useContour:{value:false},neutralOnly:{value:false},neutralThreshold:{value:.5},neutralBackground:{value:null as THREE.Texture|null},fill:{value:null as THREE.Texture|null},
  origin:{value:new THREE.Vector2()},extent:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2()},
  useFixedColor:{value:false},fixedColor:{value:new THREE.Vector3()},documentBold:{value:false},hasFilled:{value:false},hueOnly:{value:false},hueShift:{value:0},kind:{value:0}};
 const material=new THREE.RawShaderMaterial({uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false,
  fragmentShader:`
  precision highp float;precision highp sampler2D;
  uniform sampler2D mask,filled,fill,contour,neutralBackground;uniform vec2 origin,extent,fieldSize;
  uniform bool useFixedColor,documentBold,hasFilled,hueOnly,useContour,neutralOnly;uniform vec3 fixedColor;uniform int kind;uniform float hueShift,neutralThreshold;
  in vec2 vUv;out vec4 outColor;
  ${v3HueSourceGLSL}
  ${uiVisibleChromaticGLSL}
  ${imagePixelInnerEdgeGLSL}
  void main(){
   if(kind==2){outColor=vec4(v3HueSource(texture(fill,vUv).rgb,hueOnly,hueShift),1.0);return;}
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
   if(useContour&&(!neutralOnly||!uiVisibleChromatic(texture(neutralBackground,uv).rgb,neutralThreshold)))a=clamp(imagePixelInnerEdge(nativeCover,textureLod(contour,vUv,0.0).r)+extra*(documentBold?.5:1.0),0.0,1.0);
   if(a<=0.0){outColor=vec4(0.0);return;}
   if(kind==1){outColor=vec4(1.0,1.0,1.0,a);return;}
   outColor=vec4(v3HueSource(useFixedColor?fixedColor:texture(fill,uv).rgb,hueOnly,hueShift),a);
  }`});
 const quad=new FullScreenQuad(material);
 // The old CPU path and the GPU path start with the identical RGBA8 sample.
 // Quantization, glyph geometry and source selection therefore remain unchanged.
 function drawSource(s:Sample){
  target.setSize(s.w,s.h);
  uniforms.mask.value=s.mask;uniforms.filled.value=s.filled;uniforms.fill.value=s.fill;uniforms.contour.value=s.contour;uniforms.useContour.value=!!s.contour;uniforms.neutralOnly.value=!!s.neutralBackground;uniforms.neutralThreshold.value=s.neutralThreshold;uniforms.neutralBackground.value=s.neutralBackground??s.fill;
  uniforms.origin.value.copy(s.origin);uniforms.extent.value.copy(s.extent);uniforms.fieldSize.value.copy(s.fieldSize);
  uniforms.useFixedColor.value=s.fixed;uniforms.fixedColor.value.copy(s.fixedColor);uniforms.documentBold.value=s.documentBold;
  uniforms.hasFilled.value=!!s.filled;uniforms.hueOnly.value=s.hueOnly;uniforms.hueShift.value=s.hueShift;uniforms.kind.value=s.kind==='joint'?0:s.kind==='coverage'?1:2;
  const old=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}finally{renderer.setRenderTarget(old);}
  return target.texture;
 }
 let gpu:ReturnType<typeof createV3GpuPropagation>|undefined;
 // Retain a diagnostic path to the original CPU reference, without
 // introducing another saved preference or changing propagation modes.
 let gpuEnabled=!new URLSearchParams(location.search).has('v3cpu')&&supportsV3Gpu(renderer);
 return {users:0,running:0,
  get gpuEnabled(){return gpuEnabled;},
  gpu(s:Sample,ratio:number,settings:V3GlowSettings,reuse?:V3GpuField){
   if(!gpuEnabled)return;
   try{
    gpu??=createV3GpuPropagation(renderer);
    return gpu.convolve(drawSource(s),s.w,s.h,s.kind,ratio,settings,reuse);
   }catch(error){
    gpuEnabled=false;gpu?.dispose();gpu=undefined;
    console.warn('V3 GPU propagation unavailable; retaining CPU reference',error);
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
const sourceKey=(s:V3GlowSettings)=>s.cap?[s.sourceMode??'rgb',v3HueShift(s),true,s.stops,s.uniform]:[s.sourceMode??'rgb',v3HueShift(s),false];
const kernelKey=(s:V3GlowSettings,ratio:number)=>[s.spread,s.distribution,ratio];

// Both alternatives implement the same contract. The separate backend owns
// a local coverage cache and leases a screen-wide color cache. The joint
// backend owns only a local RGB cache and never bakes during continuous motion.
export function createV3GlyphPropagation(renderer:THREE.WebGLRenderer,notify:()=>void){
 let sampler=samplers.get(renderer);if(!sampler){sampler=createSampler(renderer);samplers.set(renderer,sampler);}
 sampler.users++;const owned=sampler;
 const joint=createCache(renderer,notify),coverage=createCache(renderer,notify);
 let preview:ReturnType<typeof createV3Preview>|undefined,textureCoverage:Cache|undefined;
 let color:ReturnType<typeof leaseColor>|undefined,lastMode:V3GlowSettings['propagation']|undefined,lastPatternOnly=false;
 function clear(){joint.clear();coverage.clear();textureCoverage?.clear();color?.release();color=undefined;lastMode=undefined;lastPatternOnly=false;}
 return {clear,update(s:V3GlowSettings,ratio:number,revision:number,u:V3PropagationInput,allowPreview=true){
  const text=v3TextEmissionEnabled(s),texture=v3TextureGlowEnabled(s),patternOnly=texture&&!text;
  if(!text&&!texture)return;
  if(lastMode!==s.propagation){clear();lastMode=s.propagation;}
  if(patternOnly&&!lastPatternOnly){joint.clear();color?.release();color=undefined;}
  lastPatternOnly=patternOnly;
  const mask=u.mask.value,fill=u.baseFill.value;
  if(!fill)return;
  const {width:w,height:h}=mask.image;
  const fixed=u.fixedGlow.value,filled=u.hasFilledMask.value?u.filledMask.value:null;
  const origin=new THREE.Vector2(u.surface.value.x+u.maskBounds.value.x,u.surface.value.y+u.maskBounds.value.y);
  const extent=new THREE.Vector2(u.maskBounds.value.z,u.maskBounds.value.w),fieldSize=u.backdropSize.value.clone();
  const contour=u.v3TextEffect.value===1?u.core.value:null;
  const neutralBackground=contour&&u.v3NeutralEdges.value?u.baseContour.value:null;
  const neutralPosition=neutralBackground?[origin.toArray(),extent.toArray(),fieldSize.toArray()]:null;
  const shape=JSON.stringify([neutralBackground?[neutralBackground.uuid,revision,u.v3NeutralThreshold.value]:null,mask.uuid,mask.version,filled?.uuid,filled?.version,w,h,ratio,u.documentBoldStroke.value,contour?.uuid,contour?u.v3ContourRevision.value:null]);
  const source=fixed?['fixed',...u.fixedColor.value.toArray()]:[fill.uuid,revision];
  const base={mask,filled,contour,neutralBackground,fill,origin,extent,fieldSize,fixed,fixedColor:u.fixedColor.value.clone(),documentBold:u.documentBoldStroke.value,hueOnly:s.sourceMode==='hue',hueShift:v3HueShift(s),neutralThreshold:u.v3NeutralThreshold.value};
  const job=(kind:Kind,width:number,height:number,scale:number,settings:V3GlowSettings=s):Job=>{
   const sample={...base,kind,w:width,h:height};
   return {w:width,h:height,kind,ratio:scale,settings,sample:()=>owned.sample(sample),
    gpu:owned.gpuEnabled?reuse=>owned.gpu(sample,scale,settings,reuse):undefined};
  };
  const textureSpread=v3TextureSpread(s),textureSettings={...s,spread:textureSpread};
  const fallback=(coverageOnly=false)=>{if(!allowPreview)return;preview??=createV3Preview(renderer);return preview.update(coverageOnly?textureSettings:s,ratio,revision,u,coverageOnly,texture?textureSpread:undefined);};
  // Separate emission and texture share a scalar field only when their
  // kernels match. A second scalar cache exists only for distinct radii.
  const textCoverage=text&&s.propagation==='separate';
  const distinct=textCoverage&&texture&&textureSpread!==s.spread;
  const anchorCache=distinct?(textureCoverage??=createCache(renderer,notify)):coverage;
  const requestCoverage=(cache:Cache,settings:V3GlowSettings)=>{
   const key=JSON.stringify([shape,neutralPosition,kernelKey(settings,ratio)]);
   cache.request(key,key,job('coverage',w,h,ratio,settings),SETTLE_MS,JSON.stringify(kernelKey(settings,ratio)));
   return cache.read(key);
  };
  const g=textCoverage?requestCoverage(coverage,s):undefined;
  const anchor=texture?(textCoverage&&!distinct?g:requestCoverage(anchorCache,textureSettings)):undefined;
  if(!distinct&&textureCoverage){textureCoverage.dispose();textureCoverage=undefined;}
  const propagated=()=>{
   if(patternOnly)return anchor?{halo:anchor.field,uniform:null,color:null,colorUniform:null,levels:undefined,anchorLevels:undefined}:fallback(true);
   if(s.propagation==='joint'){
    const compatible=JSON.stringify([shape,source,neutralPosition,kernelKey(s,ratio),sourceKey(s)]),key=JSON.stringify([shape,source,neutralPosition,fixed?null:origin.toArray(),fixed?null:fieldSize.toArray(),kernelKey(s,ratio),sourceKey(s)]);
    joint.request(key,compatible,job('joint',w,h,ratio),SETTLE_MS,JSON.stringify([source,kernelKey(s,ratio),sourceKey(s)]));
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
