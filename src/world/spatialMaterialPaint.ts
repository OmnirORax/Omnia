import {acSourceTuning,acSourceInkGLSL,acMaterialInkGLSL,acMaterialUniforms} from '../properties/acSourceInk.ts';
import {acEdgeContrastGLSL} from '../properties/uiEdgeContrast.ts';
import {effectiveMotifGlow,effectivePaintTuning,paintConsumerInputs} from '../scene/imageV2Settings.ts';
import {DataTexture,Vector2,Vector3,Vector4,type Material,type Texture} from 'three';
import {activeUiEmission,uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {acCoreSettings,acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
import {acquireTextWallpaper,screenSpatialPalette} from '../scene/documentWallpaper.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {PaintLeaf} from '../scene/autoColorChannels.ts';

const empty=new DataTexture(new Uint8Array([0,0,0,0]),1,1);
empty.needsUpdate=true;
const viewport={value:new Vector2(1,1)};
export function bindWorldSpatialViewport(width:number,height:number){viewport.value.set(width,height);}

type TextureUniform={readonly value:Texture};
type NumberUniform={readonly value:number};
type SourceUniforms={worldSourceMaterial:{value:Vector4};worldSourceBlackOnly:{value:boolean};worldSourceColor:{value:Vector3};worldSourceHasColor:{value:boolean}};
type CoreUniforms={worldInkMaterial:{value:Vector4};worldACBrightness:{value:number};worldACEnabled:{value:boolean};worldACLocked:{value:boolean};worldACCap:{value:boolean};worldACTuning:{value:Vector4}};
type WorldGlowSource={field:TextureUniform;ready:NumberUniform;source:SourceUniforms;channel:'nodeGlow'|'binderGlow'};
const weights=new WeakMap<Material,NumberUniform>();
export const worldSpatialWeight=(material:Material)=>weights.get(material)?.value;
const emission=new WeakMap<Material,WorldGlowSource>();
export const worldSpatialGlowSource=(material:Material)=>emission.get(material);
export const worldSpatialGlowChannel=(material:Material)=>emission.get(material)?.channel;
const emissionMasks=new WeakMap<Material,{gain:{value:number};state:{source?:WorldGlowSource}}>();
const bloomViewport={value:new Vector2(1,1)};
export function bindWorldSpatialBloomViewport(width:number,height:number){bloomViewport.value.set(width,height);}

export function paintWorldSpatialEmission(original:Material,mask:Material,intensity:number,automatic=true,directEmission=false){
 const source=automatic?emission.get(original):undefined,existing=emissionMasks.get(mask);
 if(existing){existing.gain.value=intensity;existing.state.source=source;return;}
 if(!source)return;
 const gain={value:intensity},state:{source?:typeof source}={source};
 emissionMasks.set(mask,{gain,state});
 bindField(mask,
  {get value(){return state.source?.field.value??empty;}},
  {get value(){return state.source?.ready.value??0;}},
  gain,bloomViewport,{
   worldSourceMaterial:{get value(){return state.source?.source.worldSourceMaterial.value??identitySource;}},
   worldSourceBlackOnly:{get value(){return state.source?.source.worldSourceBlackOnly.value??false;}},
   worldSourceColor:{get value(){return state.source?.source.worldSourceColor.value??identityColor;}},
   worldSourceHasColor:{get value(){return state.source?.source.worldSourceHasColor.value??false;}}
  },true,undefined,directEmission);
}

const identitySource=new Vector4(1,0,1,0),identityColor=new Vector3();
const makeSource=():SourceUniforms=>({worldSourceMaterial:{value:identitySource.clone()},worldSourceBlackOnly:{value:false},worldSourceColor:{value:identityColor.clone()},worldSourceHasColor:{value:false}});
function bindField(material:Material,field:TextureUniform,ready:NumberUniform,weight:NumberUniform,dimensions:typeof viewport,source:SourceUniforms,isEmission=false,core?:CoreUniforms,directEmission=false){
 weights.set(material,weight);
 const before=material.onBeforeCompile,programKey=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  before.call(material,shader,renderer);
  Object.assign(shader.uniforms,{spatialWorldField:field,spatialWorldReady:ready,spatialWorldWeight:weight,spatialWorldViewport:dimensions,...source});
  if(core)Object.assign(shader.uniforms,core);
  shader.fragmentShader=SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+acSourceInkGLSL+(core?acEmissionCompositeGLSL+acEdgeContrastGLSL+acMaterialInkGLSL+'uniform bool worldACEnabled,worldACLocked,worldACCap;uniform vec4 worldACTuning,worldInkMaterial;uniform float worldACBrightness;\n':'')+`
uniform vec4 worldSourceMaterial;uniform vec3 worldSourceColor;
uniform bool worldSourceBlackOnly,worldSourceHasColor;
uniform sampler2D spatialWorldField;
uniform float spatialWorldReady, spatialWorldWeight;
uniform vec2 spatialWorldViewport;
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
if(spatialWorldReady>.5 && spatialWorldWeight>=0.0){
 // Preserve legacy mask weighting; direct AC instead consumes backdrop RGB.
 vec4 fieldSample=texture2D(spatialWorldField,gl_FragCoord.xy/spatialWorldViewport);
 vec3 rawInk=fieldSample.rgb,sourceRaw=worldSourceHasColor?worldSourceColor:rawInk,sourceInk=acSourceInk(sourceRaw,worldSourceMaterial,worldSourceBlackOnly);
 diffuseColor.rgb=linearColour(sourceInk)*${isEmission&&!directEmission?(material.userData.nodeSpreadWeight?'(nodeWeight>=0.0?1.0:fieldSample.a)*':'fieldSample.a*'):''}spatialWorldWeight;
 ${core?'if(worldACEnabled&&(!worldACLocked||worldACTuning.w>0.0))diffuseColor.rgb=acCoreInk(displayColour(diffuseColor.rgb),worldACLocked,worldACTuning.x,worldACTuning.y,worldACCap,worldACTuning.z,worldACTuning.w);if(worldACBrightness!=1.0)diffuseColor.rgb=linearColour(clamp(displayColour(diffuseColor.rgb)*worldACBrightness,0.0,1.0));if(any(notEqual(worldInkMaterial.yz,vec2(0.0)))){bool neutral=uiNeutralEffect(sourceRaw,worldSourceMaterial.w>0.0?worldSourceMaterial.w:.09,worldSourceBlackOnly);if(!(int(worldInkMaterial.w)>=2&&neutral))diffuseColor.rgb=linearColour(acOffsetInk(displayColour(diffuseColor.rgb),sourceInk,worldInkMaterial.yz,neutral&&worldSourceMaterial.w>0.0));}':''}
}`);
 };
 material.customProgramCacheKey=()=>programKey+(isEmission?(directEmission?'|world-spatial-direct-emission':'|world-spatial-emission'):'|world-spatial-fill');
 material.needsUpdate=true;
}

/** Compare only the existing carriers the world renderer actually consumes. */
export const worldPaintConsumerInputs=(palette?:TextPalette)=>paintConsumerInputs(palette,['nodes','binders','text','textContour'],['nodeGlow','binderGlow','glyphGlow']);

/** The graph's existing materials sample the same wallpaper attachment as its labels. */
export function createWorldSpatialPaint(){
 let frame:ReturnType<typeof acquireTextWallpaper>|undefined,key='';
 const materials=new WeakMap<Material,{value:number}>();
 const makeCore=():CoreUniforms=>({worldInkMaterial:{value:new Vector4()},worldACBrightness:{value:1},worldACEnabled:{value:false},worldACLocked:{value:true},worldACCap:{value:false},worldACTuning:{value:new Vector4(1,0,0,0)}});
 const cores={nodes:makeCore(),binders:makeCore()},sources={nodes:makeSource(),binders:makeSource()},legacy=makeSource();
 let patternTargets:ReadonlySet<PaintLeaf>=new Set();
 const field=(channel:'nodes'|'binders')=>({get value(){const index=patternTargets.size&&!patternTargets.has(channel)?1:0;return frame?.colorTextures?.[index]??empty;}});
 const ready={get value(){return frame?.colorTextures?1:0;}};
 const glow=(channel:'nodeGlow'|'binderGlow')=>({channel,source:legacy,field:{get value(){const index=patternTargets.size&&!patternTargets.has(channel)?1:0;return frame?.colorTextures?.[index]??empty;}},ready});
 const glows={nodeGlow:glow('nodeGlow'),binderGlow:glow('binderGlow')};
 return {
  update(palette?:TextPalette,selected:ReadonlySet<PaintLeaf>=new Set(),activeGlow:Readonly<Record<'nodeGlow'|'binderGlow',boolean>>={nodeGlow:true,binderGlow:true}){
   const source=screenSpatialPalette(palette,selected.size>0),next=JSON.stringify([source,[...selected],activeGlow])??'';
   if(next===key)return;
   key=next;patternTargets=selected;
   const emission=activeUiEmission(source),fallback=acSourceTuning(emission);
   const legacyUniforms=acMaterialUniforms(fallback);
   legacy.worldSourceMaterial.value.set(...legacyUniforms.source);legacy.worldSourceColor.value.set(...legacyUniforms.color);legacy.worldSourceHasColor.value=legacyUniforms.hasColor;legacy.worldSourceBlackOnly.value=fallback.neutralBlackOnly;
   for(const channel of ['nodes','binders'] as const){
    const core=cores[channel],leaf=channel==='nodes'?'nodeGlow':'binderGlow',glow=effectiveMotifGlow(source,leaf,activeGlow[leaf]);
    const tuning=effectivePaintTuning(source,channel),material=tuning.material,profile=material??fallback,uniforms=acMaterialUniforms(profile,material);
    sources[channel].worldSourceMaterial.value.set(...uniforms.source);sources[channel].worldSourceColor.value.set(...uniforms.color);sources[channel].worldSourceHasColor.value=uniforms.hasColor;sources[channel].worldSourceBlackOnly.value=profile.neutralBlackOnly;core.worldInkMaterial.value.set(...uniforms.ink);
    const settings=acCoreSettings(emission&&{...emission,glow,paleAmount:material?.paleAmount??emission.paleAmount});
    core.worldACBrightness.value=tuning.brightness;
    core.worldACEnabled.value=settings.enabled;core.worldACLocked.value=settings.locked;core.worldACCap.value=settings.cap;core.worldACTuning.value.set(...settings.tuning);
   }
   const previous=frame;frame=source&&acquireTextWallpaper(source,true,true);previous?.release();
  },
  apply(material:Material,automatic:boolean|undefined,brightness=1,channel:'nodes'|'binders'='nodes'){
   const current=materials.get(material);
   if(current){current.value=automatic?brightness:-1;return;}
   if(!automatic)return;
   const weight={value:brightness};materials.set(material,weight);
   bindField(material,field(channel),ready,weight,viewport,sources[channel],false,cores[channel]);
  },
  applyGlow(material:Material,automatic:boolean,channel:'nodeGlow'|'binderGlow'='nodeGlow'){
   if(automatic)emission.set(material,glows[channel]);else emission.delete(material);
  },
 };
}
