import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {createACGpuPropagation,supportsACGpu,type ACGpuField} from '../text/uiEmissionGpuPropagation.ts';
import {acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
import {activeUiEmission,activeACGlow,acTextEmissionEnabled,DEFAULT_AC_GLOW,uiEmissionMathGLSL,type ACGlowSettings} from '../properties/uiEmission.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {acPreviewProfile,AC_PREVIEW_LEVELS} from '../scene/uiEmissionPreview.mjs';
import {acTextAccumulationScale} from '../scene/uiEmissionPropagationMath.mjs';
import {sigmaToMipmapLod} from '../scene/mipmapTextGlow.ts';
import {effectiveMotifGlow} from '../scene/imageV2Settings.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {GraphGlowExperiment} from '../sceneGlow.ts';
export type WorldACMode='preview'|'exact';
export function worldACMode():WorldACMode|undefined{
 const mode=typeof location==='undefined'?null:new URLSearchParams(location.search).get('worldac');
 return mode==='preview'||mode==='exact'?mode:undefined;
}
export function worldACLabelsEnabled(){return !!worldACMode()&&new URLSearchParams(location.search).get('worldaclabels')==='1';}
const tex=()=>({value:null as T.Texture|null});
function frameUniforms(){return {
 worldACHalo:tex(),worldACCoverage:tex(),worldACLevels:{value:Array.from({length:AC_PREVIEW_LEVELS},()=>new T.Vector2())},
 worldACPreview:{value:true},worldACSharp:{value:true},worldACHighlight:{value:0},worldACRadianceScale:{value:1},worldACAccumulation:{value:new T.Vector2(1,-1)},
};}
export type WorldACFrame=ReturnType<typeof frameUniforms>;
// The identical display-space emission overlay is used with or without a wallpaper.
// Coverage protects the existing sharp graph core. Unlike additive bloom, an
// exterior halo does not inherit or increase the destination's RGB channels.
export const worldACCompositionGLSL=`
 uniform sampler2D worldACHalo,worldACCoverage;
 uniform vec2 worldACLevels[${AC_PREVIEW_LEVELS}],worldACAccumulation;
 uniform bool worldACPreview,worldACSharp;
 uniform float worldACHighlight,worldACRadianceScale;
 vec3 worldACComposite(vec3 base,vec2 uv){
  vec3 light=vec3(0.0);float mass=0.0;
  if(worldACPreview){
   for(int i=0;i<${AC_PREVIEW_LEVELS};i++){
    vec2 level=worldACLevels[i];if(level.y==0.0)continue;
    light+=textureLod(worldACHalo,uv,level.x).rgb*level.y;
    if(worldACAccumulation.y>=0.0)mass+=textureLod(worldACCoverage,uv,level.x).r*level.y;
   }
  }else{vec4 sampleLight=texture2D(worldACHalo,uv);light=sampleLight.rgb;mass=sampleLight.a;}
  float scale=worldACAccumulation.x;
  if(worldACAccumulation.y>=0.0&&mass>0.0)scale=min(scale,worldACAccumulation.y/mass);
  vec4 emission=acEmissionLayer(displayColour(acResponse(max(light*(scale*worldACRadianceScale),vec3(0.0)),worldACHighlight)),0.0);
  if(worldACSharp)emission*=1.0-clamp(textureLod(worldACCoverage,uv,0.0).r,0.0,1.0);
  return emission.a>0.0?linearColour(emission.rgb+displayColour(base)*(1.0-emission.a)):base;
 }`;
/** One shared graph field. Preview consumes the existing linear emission
 * texture directly; exact comparison alone encodes straight RGB/coverage. */
export function createWorldACGlow(renderer:T.WebGLRenderer,mode:WorldACMode,externalComposite=false,includeWorldLabels=false){
 const frame=frameUniforms(),exactMode=mode==='exact'&&supportsACGpu(renderer);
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
 const sameField=(a:ACGlowSettings,b:ACGlowSettings)=>a===b||a.spread===b.spread&&a.distribution===b.distribution&&a.propagation===b.propagation&&a.sharp===b.sharp&&a.highlight===b.highlight&&(a.textAccumulationLimit??null)===(b.textAccumulationLimit??null);
 let selected:ACGlowSettings|undefined,mixed=false;
 const accumulation=new WeakMap<ACGlowSettings,number>();
 function selectField(next:ACGlowSettings){
  if(settings===next&&frame.worldACAccumulation.value.y===(next.textAccumulationLimit??-1))return;
  settings=next;frame.worldACSharp.value=next.sharp;frame.worldACHighlight.value=next.highlight;
  let scale=accumulation.get(next);
  if(scale===undefined){scale=acTextAccumulationScale(next.spread,next.distribution,next.textAccumulationLimit);accumulation.set(next,scale);}
  frame.worldACAccumulation.value.set(scale,next.textAccumulationLimit??-1);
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
 const driver:GraphGlowExperiment={
  frame,externalComposite,directSource:true,sourceMipmaps:!exactMode,includeWorldLabels,
  beginSources:()=>{frame.worldACRadianceScale.value=1;selected=undefined;mixed=false;},
  includeSourceSettings:source=>{
   if(source&&!acTextEmissionEnabled(source))return;
   frame.worldACRadianceScale.value=Math.max(frame.worldACRadianceScale.value,peak(source));
   const profile=source??ordinary??DEFAULT_AC_GLOW;
   if(!selected)selected=profile;
   else if(!mixed&&!sameField(selected,profile))mixed=true;
  },
  endSources:()=>selectField(mixed?ordinary??DEFAULT_AC_GLOW:selected??ordinary??DEFAULT_AC_GLOW),
  sourceNormalization:()=>frame.worldACRadianceScale.value,
  sourceSettings:channel=>channel==='nodeGlow'?node:channel==='binderGlow'?binder:undefined,
  render(r,target,base,output){
   const ratio=Math.min(target.width/width,target.height/height),profileKey=JSON.stringify([settings.spread,settings.distribution,ratio,target.width,target.height]);
   frame.worldACCoverage.value=target.textures[1];frame.worldACPreview.value=!exactMode;
   // Changing the render target completes generation of the emitter mipmaps.
   r.setRenderTarget(exactMode?encoded!:output);
   if(exact&&encoded&&encode){
    encoded.setSize(target.width,target.height);encode.uniforms.rgb.value=target.textures[0];encode.uniforms.coverage.value=target.textures[1];
    quad.material=encode;r.setRenderTarget(encoded);quad.render(r);
    field=exact.convolve(encoded.texture,target.width,target.height,'joint',ratio,{...settings,stops:0,uniform:0,cap:false},field);
    frame.worldACHalo.value=field.field;
   }else{
    frame.worldACHalo.value=target.textures[0];
    if(key!==profileKey){
     const profile=acPreviewProfile(settings.spread,settings.distribution,ratio),maxLod=Math.floor(Math.log2(Math.max(target.width,target.height)));
     for(let i=0;i<AC_PREVIEW_LEVELS;i++){const p=profile[i];frame.worldACLevels.value[i].set(p?sigmaToMipmapLod(p.radius*.5,maxLod):0,p?.weight??0);}
     key=profileKey;
    }
   }
   if(!externalComposite){mix.uniforms.base.value=base.texture;quad.material=mix;r.setRenderTarget(output);quad.render(r);}
  },
  dispose(){field?.dispose();exact?.dispose();encoded?.dispose();encode?.dispose();mix.dispose();quad.dispose();},
 };
 return {...driver,frame,configure,get mixedProfiles(){return mixed;}};
}
