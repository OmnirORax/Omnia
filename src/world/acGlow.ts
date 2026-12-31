import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {createACGpuPropagation,supportsACGpu,type ACGpuField} from '../text/uiEmissionGpuPropagation.ts';
import {acEmissionCompositeGLSL,acEmissionLimitGLSL} from '../text/uiEmissionACComposite.ts';
import {activeUiEmission,activeACGlow,acTextEmissionEnabled,DEFAULT_AC_GLOW,uiEmissionMathGLSL,type ACGlowSettings} from '../properties/uiEmission.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {acPreviewProfile,AC_PREVIEW_LEVELS} from '../scene/uiEmissionPreview.mjs';
import {acKernel,acTextAccumulationScale} from '../scene/uiEmissionPropagationMath.mjs';
import {sigmaToMipmapLod} from '../scene/mipmapTextGlow.ts';
import {effectiveMotifGlow} from '../scene/imageV2Settings.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {GraphGlowExperiment} from '../sceneGlow.ts';
export type WorldACMode='preview'|'exact';
/** Keep the new renderer opt-in until it matches the accepted world appearance.
 * Leave activation routing in place for the post-parity rollout. */
const DEFAULT_WORLD_AC=false;
export function worldACMode(search=typeof location==='undefined'?'':location.search,activeGraph=false):WorldACMode|undefined{
 const mode=new URLSearchParams(search).get('worldac');
 return mode==='preview'||mode==='exact'?mode:mode===null&&activeGraph&&DEFAULT_WORLD_AC?'preview':undefined;
}
export function worldACLabelsEnabled(search=typeof location==='undefined'?'':location.search){return !!worldACMode(search,true)&&new URLSearchParams(search).get('worldaclabels')!=='0';}
const tex=()=>({value:null as T.Texture|null});
export function frameUniforms(){return {
 worldACSeparate:{value:false},worldACNode:{value:false},worldACColorLimit:{value:new T.Vector2(-1,1)},
 worldACHalo:tex(),worldACCoverage:tex(),worldACLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new T.Vector2())},
 worldACPreview:{value:true},worldACSharp:{value:true},worldACHighlight:{value:0},worldACRadianceScale:{value:1},worldACAccumulation:{value:new T.Vector2(1,-1)},
 worldACResolved:{value:false},worldACResolvedHalo:tex(),
};}
export type WorldACFrame=ReturnType<typeof frameUniforms>;
// The identical display-space emission overlay is used with or without a wallpaper.
// Coverage protects the existing sharp graph core. Unlike additive bloom, an
// exterior halo does not inherit or increase the destination's RGB channels.
const worldACLayerGLSL=`
 vec3 worldACLight(sampler2D halo,sampler2D coverage,vec2 levels[${AC_PREVIEW_LEVELS}],bool preview,float radianceScale,vec2 accumulation,vec2 uv){
  vec3 light=vec3(0.0);float mass=0.0;
  if(preview){
   for(int i=0;i<${AC_PREVIEW_LEVELS};i++){
    vec2 level=levels[i];if(level.y==0.0)continue;
    light+=textureLod(halo,uv,level.x).rgb*level.y;
    if(accumulation.y>=0.0)mass+=textureLod(coverage,uv,level.x).r*level.y;
   }
  }else{vec4 sampleLight=texture2D(halo,uv);light=sampleLight.rgb;mass=sampleLight.a;}
  float scale=accumulation.x;
  if(accumulation.y>=0.0&&mass>0.0)scale=min(scale,accumulation.y/mass);
  return max(light*(scale*radianceScale),vec3(0.0));
 }
 vec4 worldACLayer(sampler2D halo,sampler2D coverage,vec2 levels[${AC_PREVIEW_LEVELS}],bool preview,bool sharp,float highlight,float radianceScale,vec2 accumulation,vec2 uv){
  vec4 emission=acEmissionLayer(displayColour(acResponse(worldACLight(halo,coverage,levels,preview,radianceScale,accumulation,uv),highlight)),0.0);
  if(sharp)emission*=1.0-clamp(textureLod(coverage,uv,0.0).r,0.0,1.0);
  return emission;
 }`;
// Specialize the same accepted radiance response for each packed field.
// Only the split variant needs additional samplers.
function geometryLayer(prefix:string){
 const layer=` ${acEmissionLimitGLSL.replaceAll('acHighlight','worldACHighlight').replaceAll('acGlowColorLimit','worldACColorLimit')}
 vec4 worldACGeometry(vec2 uv){
   vec4 emission;
   vec4 field=texture2D(worldACHalo,uv);
   float scale=worldACAccumulation.x;
   if(worldACAccumulation.y>=0.0&&field.a>0.0)scale=min(scale,worldACAccumulation.y/field.a);
   vec3 light=field.rgb*(scale*worldACRadianceScale);
   if(worldACSeparate)light*=field.a;
   vec3 lit=limitEmissionColor(acResponse(light,worldACHighlight),light,field.a*scale);
   emission=acEmissionLayer(displayColour(lit),0.0);
   return emission;
 }`;
 return layer.replaceAll('worldAC',prefix).replaceAll('limitEmissionColor',prefix+'Limit').replaceAll('limitGlowDisplayColor',prefix+'DisplayLimit');
}
export const worldACCompositionGLSL=`
 ${worldACLayerGLSL}
 uniform sampler2D worldACHalo,worldACCoverage,worldACResolvedHalo;
 uniform vec2 worldACLevels[${AC_PREVIEW_LEVELS}],worldACAccumulation;
 uniform bool worldACPreview,worldACSharp,worldACResolved,worldACNode,worldACSeparate;
 uniform vec2 worldACColorLimit;
 uniform float worldACHighlight,worldACRadianceScale;
 ${geometryLayer('worldAC')}
 #ifdef WORLD_AC_SPLIT
 uniform sampler2D extraACHalo,extraACCoverage;
 uniform vec2 extraACAccumulation,extraACColorLimit;
 uniform bool extraACSharp,extraACSeparate,worldACReady,extraACReady;
 uniform float extraACHighlight,extraACRadianceScale;
 ${geometryLayer('extraAC')}
 #endif
 vec3 worldACComposite(vec3 base,vec2 uv){
  vec4 emission;
  if(worldACNode){
   #ifdef WORLD_AC_SPLIT
   if(worldACReady&&extraACReady){
    vec3 light=worldACGeometry(uv).rgb+extraACGeometry(uv).rgb;
    float protectedCoverage=worldACSharp?texture2D(worldACCoverage,uv).a:0.0;
    if(extraACSharp)protectedCoverage+=texture2D(extraACCoverage,uv).a;
    emission=acEmissionLayer(light/max(1.0,uiPeak(light)),0.0)*(1.0-clamp(protectedCoverage,0.0,1.0));
   }else if(extraACReady){
    emission=extraACGeometry(uv);
    if(extraACSharp)emission*=1.0-clamp(texture2D(extraACCoverage,uv).a,0.0,1.0);
   }else
   #endif
   {
    emission=worldACGeometry(uv);
    if(worldACSharp)emission*=1.0-clamp(texture2D(worldACCoverage,uv).a,0.0,1.0);
   }
  }else if(worldACResolved)emission=texture2D(worldACResolvedHalo,uv);
  else emission=worldACLayer(worldACHalo,worldACCoverage,worldACLevels,worldACPreview,worldACSharp,worldACHighlight,worldACRadianceScale,worldACAccumulation,uv);
  return emission.a>0.0?linearColour(emission.rgb+displayColour(base)*(1.0-emission.a)):base;
 }`;
/** Two attachments per field keep emitting coverage separate from the
 * material's actual opacity, which must occlude every field. The mixed
 * preview is bounded to the three global graph carriers and device limits. */
const MAX_WORLD_PREVIEW_FIELDS=3;
function worldPreviewCapacity(renderer:T.WebGLRenderer){
 const gl=renderer.getContext?.();
 return gl&&'MAX_DRAW_BUFFERS' in gl&&'MAX_COLOR_ATTACHMENTS' in gl?Math.max(1,Math.min(MAX_WORLD_PREVIEW_FIELDS,Math.floor(Math.min(gl.getParameter(gl.MAX_DRAW_BUFFERS),gl.getParameter(gl.MAX_COLOR_ATTACHMENTS))/2))):1;
}
const sameField=(a:ACGlowSettings,b:ACGlowSettings)=>a===b||a.spread===b.spread&&a.distribution===b.distribution&&a.propagation===b.propagation&&a.sharp===b.sharp&&a.highlight===b.highlight&&(a.textAccumulationLimit??null)===(b.textAccumulationLimit??null);
/** A projected geometric surface has area, unlike a glyph's per-pixel
 * emission budget. Make its halo an area average, not a sum that multiplies
 * intensity as the disk grows. Zero spread leaves only the native silhouette.
 * Apply before accumulation so equal-profile glyphs retain their original
 * kernel and can still share this field without extra attachments. */
export function worldGeometryHaloWeight(spread:number,distribution:number,ratio:number,exact=false){
 if(spread<=0)return 0;
 const mass=exact?acKernel(spread,distribution,ratio,'joint').values.reduce((sum:number,w:number)=>sum+w,0):
  acPreviewProfile(spread,distribution,ratio).reduce((sum:number,p:{weight:number})=>sum+p.weight,0);
 return Math.min(1,spread)/Math.max(1,mass);
}
/** One shared graph field. Preview consumes the existing linear emission
 * texture directly; exact comparison alone encodes straight RGB/coverage. */
export function createWorldACGlow(renderer:T.WebGLRenderer,mode:WorldACMode,externalComposite=false,includeWorldLabels=false){
 const frame=frameUniforms(),exactMode=mode==='exact'&&supportsACGpu(renderer);
 const capacity=exactMode?1:worldPreviewCapacity(renderer);
 if(mode==='exact'&&!exactMode)console.warn('Exact world AC unsupported; using preview');
 const exact=exactMode?createACGpuPropagation(renderer):undefined;
 const encoded=exactMode?new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false}):undefined;
 const vertexShader='varying vec2 sampleUv;void main(){sampleUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0,1);}';
 const encode=exactMode?new T.ShaderMaterial({depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
  uniforms:{rgb:tex(),coverage:tex()},vertexShader,
  fragmentShader:`uniform sampler2D rgb,coverage;varying vec2 sampleUv;${SCENE_COLOR_SPACE_GLSL}
  void main(){float a=texture2D(coverage,sampleUv).r;vec3 light=texture2D(rgb,sampleUv).rgb;gl_FragColor=vec4(a>0.0?displayColour(light/a):vec3(0.0),a);}` }):undefined;
 const mix=new T.ShaderMaterial({depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,
  uniforms:{base:tex(),...frame},vertexShader,
  fragmentShader:`uniform sampler2D base;varying vec2 sampleUv;${SCENE_COLOR_SPACE_GLSL}${uiEmissionMathGLSL}${acEmissionCompositeGLSL}${worldACCompositionGLSL}
  void main(){vec4 b=texture2D(base,sampleUv);gl_FragColor=vec4(worldACComposite(b.rgb,sampleUv),b.a);}`});
 const quad=new FullScreenQuad(mix);
 let palette:TextPalette|undefined,width=1,height=1,field:ACGpuField|undefined,key='';
 let settings:ACGlowSettings=DEFAULT_AC_GLOW;
 let ordinary:ACGlowSettings|undefined,node:ACGlowSettings|undefined,binder:ACGlowSettings|undefined,normalization=1;
 const peak=(glow?:ACGlowSettings)=>glow?glow.cap?1:2**glow.stops+glow.uniform:1;
 // A common field is sufficient only when the propagation and downstream
 // response agree. Color, local gain and hue are resolved before accumulation.
 const profiles:ACGlowSettings[]=[],scales:number[]=[];
 const routes=new Map<ACGlowSettings|undefined,number>();
 const geometryWeights=Array.from({length:capacity},()=>({spread:-1,distribution:0,ratio:0,weight:0}));
 let mixed=false,overflow=false,globalScale=1,activeCount=1;
 let resolved:T.WebGLRenderTarget|undefined;
 const groupSlots=Array.from({length:capacity},()=>({frame:frameUniforms(),key:''}));
 const resolvers=new Map<number,T.ShaderMaterial>();
 const accumulation=new WeakMap<ACGlowSettings,number>();
 function accumulationScale(next:ACGlowSettings){
  let scale=accumulation.get(next);
  if(scale===undefined){scale=acTextAccumulationScale(next.spread,next.distribution,next.textAccumulationLimit);accumulation.set(next,scale);}
  return scale;
 }
 function selectField(next:ACGlowSettings){
  if(settings===next&&frame.worldACAccumulation.value.y===(next.textAccumulationLimit??-1))return;
  settings=next;frame.worldACSharp.value=next.sharp;frame.worldACHighlight.value=next.highlight;
  frame.worldACAccumulation.value.set(accumulationScale(next),next.textAccumulationLimit??-1);
 }
 function configure(value:TextPalette|undefined,w:number,h:number){
  palette=value;width=Math.max(1,w);height=Math.max(1,h);
  ordinary=activeACGlow(activeUiEmission(palette));
  node=effectiveMotifGlow(palette,'nodeGlow');binder=effectiveMotifGlow(palette,'binderGlow');
  // The actual active sources select the field at render time. The ordinary
  // profile is the explicit single-field fallback for heterogeneous scenes.
  selectField(ordinary??DEFAULT_AC_GLOW);
  // Linear convolution commutes with a common scalar. Normalize before the
  // half-float target to avoid overflow at the upper AC intensity range.
  normalization=Math.max(1,peak(node),peak(binder));frame.worldACRadianceScale.value=normalization;
 }
 function setPreview(slot:WorldACFrame,profile:ACGlowSettings,target:T.WebGLRenderTarget,ratio:number,part:number,previous:string){
  slot.worldACHalo.value=target.textures[part*2];slot.worldACCoverage.value=target.textures[part*2+1];
  const next=JSON.stringify([profile.spread,profile.distribution,ratio,target.width,target.height]);
  if(previous!==next){
   const levels=acPreviewProfile(profile.spread,profile.distribution,ratio),maxLod=Math.floor(Math.log2(Math.max(target.width,target.height)));
   for(let i=0;i<AC_PREVIEW_LEVELS;i++){const p=levels[i];slot.worldACLevels.value[i].set(p?sigmaToMipmapLod(p.radius*.5,maxLod):0,p?.weight??0);}
  }
  return next;
 }
 function resolvePreview(r:T.WebGLRenderer,target:T.WebGLRenderTarget,ratio:number){
  let material=resolvers.get(activeCount);
  if(!material){
   const uniforms:Record<string,T.IUniform>={},declarations:string[]=[],layers:string[]=[],merge:string[]=[],response:string[]=[];
   for(let i=0;i<activeCount;i++){
    const u=groupSlots[i].frame;
    Object.assign(uniforms,{['halo'+i]:u.worldACHalo,['coverage'+i]:u.worldACCoverage,['levels'+i]:u.worldACLevels,['sharp'+i]:u.worldACSharp,['highlight'+i]:u.worldACHighlight,['scale'+i]:u.worldACRadianceScale,['accumulation'+i]:u.worldACAccumulation});
    declarations.push(`uniform sampler2D halo${i},coverage${i};uniform vec2 levels${i}[${AC_PREVIEW_LEVELS}],accumulation${i};uniform bool sharp${i};uniform float highlight${i},scale${i};`);
    layers.push(`vec3 light${i}=worldACLight(halo${i},coverage${i},levels${i},true,scale${i},accumulation${i},sampleUv);if(sharp${i})protectedCoverage+=textureLod(coverage${i},sampleUv,0.0).r;`);
    // Equal response profiles combine linear light before the nonlinear
    // shoulder, even if their propagation kernels independently differ.
    if(i)merge.push(Array.from({length:i},(_,j)=>`${j?'else ':''}if(highlight${i}==highlight${j}){light${j}+=light${i};light${i}=vec3(0.0);}`).join(''));
    response.push(`emission+=displayColour(acResponse(light${i},highlight${i}));`);
   }
   // Distinct response groups add display emission without draw-order
   // dependence. Protect each sharp core from every other halo too.
   material=new T.ShaderMaterial({depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,uniforms,vertexShader,
    fragmentShader:`varying vec2 sampleUv;${SCENE_COLOR_SPACE_GLSL}${uiEmissionMathGLSL}${acEmissionCompositeGLSL}${worldACLayerGLSL}${declarations.join('')}
    void main(){vec3 emission=vec3(0.0);float protectedCoverage=0.0;${layers.join('')}${merge.join('')}${response.join('')}emission/=max(1.0,uiPeak(emission));gl_FragColor=acEmissionLayer(emission,0.0)*(1.0-clamp(protectedCoverage,0.0,1.0));}`});
   resolvers.set(activeCount,material);
  }
  for(let i=0;i<activeCount;i++){
   const slot=groupSlots[i],u=slot.frame,p=profiles[i];
   slot.key=setPreview(u,p,target,ratio,i,slot.key);u.worldACRadianceScale.value=scales[i];u.worldACHighlight.value=p.highlight;u.worldACSharp.value=p.sharp;u.worldACAccumulation.value.set(accumulationScale(p),p.textAccumulationLimit??-1);
  }
  resolved??=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});resolved.setSize(target.width,target.height);
  quad.material=material;r.setRenderTarget(resolved);quad.render(r);
  frame.worldACResolvedHalo.value=resolved.texture;frame.worldACResolved.value=true;
 }
 const driver:GraphGlowExperiment={
  frame,externalComposite,directSource:true,sourceMipmaps:!exactMode,includeWorldLabels,
  beginSources:()=>{globalScale=1;profiles.length=0;scales.length=0;routes.clear();mixed=false;overflow=false;},
  includeSourceSettings:source=>{
   if(source&&!acTextEmissionEnabled(source))return;
   if(routes.has(source))return;
   const strength=peak(source);globalScale=Math.max(globalScale,strength);
   if(overflow)return;
   let index=routes.get(source);
   if(index===undefined){
    const profile=source??ordinary??DEFAULT_AC_GLOW;
    index=profiles.findIndex(p=>sameField(p,profile));
    if(index<0){
     index=profiles.length;if(index>=capacity){mixed=true;overflow=true;return;}
     profiles.push(profile);scales.push(1);
    }
    routes.set(source,index);
   }
   scales[index]=Math.max(scales[index],strength);mixed=profiles.length>1;
  },
  endSources:(targetWidth,targetHeight)=>{
   activeCount=overflow?1:Math.max(1,profiles.length);
   for(let i=activeCount>1?activeCount:0;i<groupSlots.length;i++){
    groupSlots[i].frame.worldACHalo.value=null;groupSlots[i].frame.worldACCoverage.value=null;
   }
   frame.worldACRadianceScale.value=globalScale;
   selectField(overflow?ordinary??DEFAULT_AC_GLOW:profiles[0]??ordinary??DEFAULT_AC_GLOW);
   const ratio=Math.min(targetWidth/width,targetHeight/height);
   for(let i=0;i<activeCount;i++){
    const p=activeCount>1?profiles[i]:settings,cached=geometryWeights[i];
    if(cached.spread!==p.spread||cached.distribution!==p.distribution||cached.ratio!==ratio){
     cached.spread=p.spread;cached.distribution=p.distribution;cached.ratio=ratio;
     cached.weight=worldGeometryHaloWeight(p.spread,p.distribution,ratio,exactMode);
    }
   }
  },
  sourceGroupCount:()=>activeCount,
  sourceGroup:source=>activeCount>1?(routes.get(source)??0):0,
  sourceNormalization:source=>activeCount>1?scales[routes.get(source)??0]:frame.worldACRadianceScale.value,
  geometryHaloWeight:source=>geometryWeights[activeCount>1?(routes.get(source)??0):0].weight,
  sourceSettings:channel=>channel==='nodeGlow'?node:channel==='binderGlow'?binder:undefined,
  render(r,target,base,output){
   const ratio=Math.min(target.width/width,target.height/height);
   frame.worldACCoverage.value=target.textures[1];frame.worldACPreview.value=!exactMode;frame.worldACResolved.value=false;
   if(activeCount>1){
    resolvePreview(r,target,ratio);
    // Bind valid textures even for the branch that is not sampled.
    frame.worldACHalo.value=target.textures[0];
    if(!externalComposite){mix.uniforms.base.value=base.texture;quad.material=mix;r.setRenderTarget(output);quad.render(r);}
    return;
   }
   resolved?.dispose();resolved=undefined;frame.worldACResolvedHalo.value=target.textures[0];
   // Changing the render target completes generation of the emitter mipmaps.
   r.setRenderTarget(exactMode?encoded!:output);
   if(exact&&encoded&&encode){
    encoded.setSize(target.width,target.height);encode.uniforms.rgb.value=target.textures[0];encode.uniforms.coverage.value=target.textures[1];
    quad.material=encode;r.setRenderTarget(encoded);quad.render(r);
    field=exact.convolve(encoded.texture,target.width,target.height,'joint',ratio,{...settings,stops:0,uniform:0,cap:false},field);
    frame.worldACHalo.value=field.field;
   }else{
    key=setPreview(frame,settings,target,ratio,0,key);
   }
   if(!externalComposite){mix.uniforms.base.value=base.texture;quad.material=mix;r.setRenderTarget(output);quad.render(r);}
  },
  dispose(){field?.dispose();exact?.dispose();encoded?.dispose();encode?.dispose();resolved?.dispose();for(const m of resolvers.values())m.dispose();mix.dispose();quad.dispose();},
 };
 return {...driver,frame,configure,get mixedProfiles(){return mixed;},get profileOverflow(){return overflow;},get activeProfiles(){return activeCount;}};
}
