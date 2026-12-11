import {motifMapped,effectiveMotifGlow,effectivePaintTuning} from '../scene/imageV2Settings.ts';
import {DataTexture,Vector2,Vector4,type Material,type Texture} from 'three';
import {activeUiEmission,uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {acCoreSettings,acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
import {acquireTextWallpaper,screenSpatialPalette} from '../scene/documentWallpaper.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import type {TextPalette} from '../properties/textPalette.ts';

const empty=new DataTexture(new Uint8Array([0,0,0,0]),1,1);
empty.needsUpdate=true;
const viewport={value:new Vector2(1,1)};
export function bindWorldSpatialViewport(width:number,height:number){viewport.value.set(width,height);}

type TextureUniform={readonly value:Texture};
type NumberUniform={readonly value:number};
type CoreUniforms={worldACBrightness:{value:number};worldACEnabled:{value:boolean};worldACLocked:{value:boolean};worldACCap:{value:boolean};worldACTuning:{value:Vector4}};
type WorldGlowSource={field:TextureUniform;ready:NumberUniform;channel:'nodeGlow'|'binderGlow'};
const emission=new WeakMap<Material,WorldGlowSource>();
export const worldSpatialGlowChannel=(material:Material)=>emission.get(material)?.channel;
const emissionMasks=new WeakMap<Material,{gain:{value:number};state:{source?:WorldGlowSource}}>();
const bloomViewport={value:new Vector2(1,1)};
export function bindWorldSpatialBloomViewport(width:number,height:number){bloomViewport.value.set(width,height);}

export function paintWorldSpatialEmission(original:Material,mask:Material,intensity:number,automatic=true){
 const source=automatic?emission.get(original):undefined,existing=emissionMasks.get(mask);
 if(existing){existing.gain.value=intensity;existing.state.source=source;return;}
 if(!source)return;
 const gain={value:intensity},state:{source?:typeof source}={source};
 emissionMasks.set(mask,{gain,state});
 bindField(mask,
  {get value(){return state.source?.field.value??empty;}},
  {get value(){return state.source?.ready.value??0;}},
  gain,bloomViewport,true);
}

function bindField(material:Material,field:TextureUniform,ready:NumberUniform,weight:NumberUniform,dimensions:typeof viewport,isEmission=false,core?:CoreUniforms){
 const before=material.onBeforeCompile,programKey=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  before.call(material,shader,renderer);
  Object.assign(shader.uniforms,{spatialWorldField:field,spatialWorldReady:ready,spatialWorldWeight:weight,spatialWorldViewport:dimensions});
  if(core)Object.assign(shader.uniforms,core);
  shader.fragmentShader=SCENE_COLOR_SPACE_GLSL+(core?uiEmissionMathGLSL+acEmissionCompositeGLSL+'uniform bool worldACEnabled,worldACLocked,worldACCap;uniform vec4 worldACTuning;uniform float worldACBrightness;\n':'')+`
uniform sampler2D spatialWorldField;
uniform float spatialWorldReady, spatialWorldWeight;
uniform vec2 spatialWorldViewport;
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
if(spatialWorldReady>.5 && spatialWorldWeight>=0.0){
 vec4 fieldSample=texture2D(spatialWorldField,gl_FragCoord.xy/spatialWorldViewport);
 diffuseColor.rgb=${isEmission?'linearColour(fieldSample.rgb)*fieldSample.a*spatialWorldWeight':'linearColour(fieldSample.rgb)*spatialWorldWeight'};
 ${core?'if(worldACEnabled&&(!worldACLocked||worldACTuning.w>0.0))diffuseColor.rgb=acCoreInk(displayColour(diffuseColor.rgb),worldACLocked,worldACTuning.x,worldACTuning.y,worldACCap,worldACTuning.z,worldACTuning.w);if(worldACBrightness!=1.0)diffuseColor.rgb=linearColour(clamp(displayColour(diffuseColor.rgb)*worldACBrightness,0.0,1.0));':''}
}`);
 };
 material.customProgramCacheKey=()=>programKey+(isEmission?'|world-spatial-emission':'|world-spatial-fill');
 material.needsUpdate=true;
}

/** The graph's existing materials sample the same wallpaper attachment as its labels. */
export function createWorldSpatialPaint(){
 let frame:ReturnType<typeof acquireTextWallpaper>|undefined,key='',activePalette:TextPalette|undefined;
 const materials=new WeakMap<Material,{value:number}>();
 const makeCore=():CoreUniforms=>({worldACBrightness:{value:1},worldACEnabled:{value:false},worldACLocked:{value:true},worldACCap:{value:false},worldACTuning:{value:new Vector4(1,0,0,0)}});
 const cores={nodes:makeCore(),binders:makeCore()};
 const field=(channel:'nodes'|'binders')=>({get value(){return frame?.colorTextures?.[motifMapped(activePalette,channel)?2:0]??empty;}});
 const ready={get value(){return frame?.colorTextures?1:0;}};
 const glow=(channel:'nodeGlow'|'binderGlow')=>({channel,field:{get value(){return frame?.colorTextures?.[motifMapped(activePalette,channel)?2:0]??empty;}},ready});
 const glows={nodeGlow:glow('nodeGlow'),binderGlow:glow('binderGlow')};
 return {
  update(palette?:TextPalette){
   const source=screenSpatialPalette(palette),next=JSON.stringify(source)??'';
   if(next===key)return;
   key=next;activePalette=source;
   const emission=activeUiEmission(source);
   for(const channel of ['nodes','binders'] as const){
    const core=cores[channel],glow=effectiveMotifGlow(source,channel==='nodes'?'nodeGlow':'binderGlow');
    const settings=acCoreSettings(emission&&{...emission,glow});
    core.worldACBrightness.value=effectivePaintTuning(source,channel).brightness;
    core.worldACEnabled.value=settings.enabled;core.worldACLocked.value=settings.locked;core.worldACCap.value=settings.cap;core.worldACTuning.value.set(...settings.tuning);
   }
   const previous=frame;frame=source&&acquireTextWallpaper(source,true);previous?.release();
  },
  apply(material:Material,automatic:boolean|undefined,brightness=1,channel:'nodes'|'binders'='nodes'){
   const current=materials.get(material);
   if(current){current.value=automatic?brightness:-1;return;}
   if(!automatic)return;
   const weight={value:brightness};materials.set(material,weight);
   bindField(material,field(channel),ready,weight,viewport,false,cores[channel]);
  },
  applyGlow(material:Material,automatic:boolean,channel:'nodeGlow'|'binderGlow'='nodeGlow'){
   if(automatic)emission.set(material,glows[channel]);else emission.delete(material);
  },
 };
}
