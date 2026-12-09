import {motifMapped,effectiveMotifGlow,effectivePaintTuning} from './scene/imageV2Settings.ts';
import {acquireTextWallpaper} from './scene/documentWallpaper.ts';
import {SCENE_COLOR_SPACE_GLSL} from './scene/pulse.ts';
import {activeUiEmission,uiEmissionMathGLSL,type ACGlowSettings} from './properties/uiEmission.ts';
import {acCoreSettings,acEmissionCompositeGLSL} from './text/uiEmissionACComposite.ts';
import {TEXT_EMISSION_THRESHOLD} from './properties/textGlow.ts';
import type {TextPalette} from './properties/textPalette.ts';
import * as T from 'three';
import {attachMaterialCoverage,declareGlowDetail} from './materialCoverage.ts';
export const TEXT_STEM_PIXELS=3;
export const textPixelRatio={value:1};
/** One existing RGBA texture stores clean coverage and authored halo coverage.
 * Opaque storage avoids canvas premultiplication corrupting the data channels. */
export function packGlowCoverage(clean:Uint8ClampedArray,halo:Uint8ClampedArray){
 if(clean.length!==halo.length||clean.length%4)throw Error('Mismatched glow coverage');
 for(let i=0;i<halo.length;i+=4){const shadow=halo[i+3];halo[i]=clean[i+3];halo[i+1]=shadow;halo[i+2]=0;halo[i+3]=255;}
}
const wallpaperViewport={value:new T.Vector2(1,1)},emissionViewport={value:new T.Vector2(1,1)};
export function bindTextEmissionViewport(width:number,height:number){emissionViewport.value.set(width,height);}
export type WorldLabelEmission={settings?:ACGlowSettings;strength:number};
export function bindTextWallpaper(width:number,height:number){
 wallpaperViewport.value.set(width,height);
}
const emptyPattern=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);emptyPattern.needsUpdate=true;
type State={brightness:{value:number};canonical:boolean;authoredStrength:number;emission:WorldLabelEmission;acEnabled:{value:boolean};acLocked:{value:boolean};acCap:{value:boolean};acTuning:{value:T.Vector4};imageFrame?:ReturnType<typeof acquireTextWallpaper>;fixedGlow:{value:boolean};manualFill:{value:boolean};textMapped:boolean;glowMapped:boolean;detail:{value:number};color:{value:T.Color};paletteKey?:string};
const sizes=new WeakMap<T.Material,State>();
export function worldLabelEmission(material:T.Material):WorldLabelEmission|undefined{const state=sizes.get(material);return state?.canonical?state.emission:undefined;}
export function updateTextureGlowStrength(material:T.Material,strength:number){const state=sizes.get(material);if(!state?.canonical)return;state.authoredStrength=strength;state.emission.strength=state.emission.settings&&!state.fixedGlow.value?1:strength;}
export function updateTextureGlowSize(material:T.MeshBasicMaterial){
 const state=sizes.get(material),image=material.map?.image as {width:number;height:number}|undefined;
 if(state&&image)state.detail.value=TEXT_STEM_PIXELS/Math.max(1,image.height);
}
export function updateTextureGlowColor(material:T.Material,color:T.ColorRepresentation){sizes.get(material)?.color.value.set(color);}
export function updateTextureTextPalette(material:T.Material,palette?:TextPalette,fixedGlow=false,manualFill=false,_inactiveFieldPalette?:TextPalette){
 const state=sizes.get(material);if(!state)return;
 const emission=activeUiEmission(palette),glow=effectiveMotifGlow(palette,'textGlow',!fixedGlow);
 const ac=acCoreSettings(emission&&{...emission,glow});
 state.brightness.value=effectivePaintTuning(palette,'text',!manualFill).brightness;
 state.acEnabled.value=ac.enabled;state.acLocked.value=ac.locked;state.acCap.value=ac.cap;state.acTuning.value.set(...ac.tuning);
 state.fixedGlow.value=fixedGlow;
 if(state.canonical){state.emission.settings=effectiveMotifGlow(palette,'textGlow',!fixedGlow);updateTextureGlowStrength(material,state.authoredStrength);}
 state.manualFill.value=manualFill;
 state.textMapped=motifMapped(palette,'text');
 state.glowMapped=motifMapped(palette,'textGlow');
 const key=palette?JSON.stringify(palette):'';if(state.paletteKey===key)return;
 const previous=state.imageFrame;
 state.imageFrame=palette?acquireTextWallpaper(palette,true):undefined;
 if(!!previous!==!!state.imageFrame||!!previous?.colorField!==!!state.imageFrame?.colorField)material.needsUpdate=true;
 previous?.release();state.paletteKey=key;
}
/** World text uses its existing coverage with canonical AC source colors. */
export function packedTextureGlow(material:T.MeshBasicMaterial,canonical=false){
 const state:State={brightness:{value:1},canonical,authoredStrength:0,emission:{strength:0},acEnabled:{value:false},acLocked:{value:true},acCap:{value:false},acTuning:{value:new T.Vector4(1,0,0,0)},fixedGlow:{value:false},manualFill:{value:false},textMapped:false,glowMapped:false,detail:{value:0},color:{value:material.color.clone()}};
 material.addEventListener('dispose',()=>{state.imageFrame?.release();state.imageFrame=undefined;});
 sizes.set(material,state);updateTextureGlowSize(material);declareGlowDetail(material,state.detail);
 attachMaterialCoverage(material,target=>{
  const before=target.onBeforeCompile;
  target.onBeforeCompile=(shader,renderer)=>{
   before.call(target,shader,renderer);
   shader.uniforms.glowInkColor=state.color;
   const sourceMask=target!==material&&state.canonical;
   const imagePixels=target===material&&!!state.imageFrame;
   if(sourceMask)Object.assign(shader.uniforms,{textFixedGlow:state.fixedGlow,wallpaperViewport:emissionViewport,
    imagePixelFrameReady:{get value(){return Number(!!state.imageFrame?.colorTextures);}},
    fieldGlow:{get value(){return state.imageFrame?.colorTextures?.[state.glowMapped?2:0]??emptyPattern;}}});
   if(imagePixels){
    Object.assign(shader.uniforms,{textACBrightness:state.brightness,textACEnabled:state.acEnabled,textACLocked:state.acLocked,textACCap:state.acCap,textACTuning:state.acTuning,
     textFixedGlow:state.fixedGlow,textManualFill:state.manualFill,wallpaperViewport,
     imagePixelFrameReady:{get value(){return Number(!!state.imageFrame?.colorTextures);}},
     fieldFill:{get value(){return state.imageFrame?.colorTextures?.[state.textMapped?2:0]??emptyPattern;}},
     fieldGlow:{get value(){return state.imageFrame?.colorTextures?.[state.glowMapped?2:0]??emptyPattern;}},
    });
   }
   const coverage=target===material?`
    float clean=coverage.r;
    float halo=${state.canonical?'0.0':'max(0.0,coverage.g-clean)'};
    vec3 ink=diffuseColor.rgb,glow=glowInkColor;
    ${imagePixels?`if(imagePixelFrameReady>.5){
     vec2 screenUV=gl_FragCoord.xy/wallpaperViewport;
     if(!textManualFill)ink=linearColour(texture2D(fieldFill,screenUV).rgb);
     if(!textFixedGlow)glow=linearColour(texture2D(fieldGlow,screenUV).rgb);
     if(textACEnabled&&(!textACLocked||(!textManualFill&&textACTuning.w>0.0)))
      ink=acCoreInk(displayColour(ink),textACLocked,textACTuning.x,textACTuning.y,textACCap,textACTuning.z,textManualFill?0.0:textACTuning.w);
     if(textACBrightness!=1.0)ink=linearColour(clamp(displayColour(ink)*textACBrightness,0.0,1.0));
    }`:''}
    halo*=step(${TEXT_EMISSION_THRESHOLD},max(glow.r,max(glow.g,glow.b)));
    float total=clean+halo;
    diffuseColor.rgb=(ink*clean+glow*halo)/max(total,.00001);
    diffuseColor.a*=total;
   `:sourceMask?`diffuseColor.a*=coverage.r;
    diffuseColor.rgb=glowInkColor;
    if(!textFixedGlow&&imagePixelFrameReady>.5)diffuseColor.rgb=linearColour(texture2D(fieldGlow,gl_FragCoord.xy/wallpaperViewport).rgb);
   `:'diffuseColor.a*=coverage.r;';
   const wallpaperShader=imagePixels?SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+acEmissionCompositeGLSL+`uniform bool textACEnabled,textACLocked,textACCap;uniform vec4 textACTuning;uniform float textACBrightness;uniform vec2 wallpaperViewport;
    uniform bool textFixedGlow,textManualFill;uniform float imagePixelFrameReady;uniform sampler2D fieldFill,fieldGlow;`:sourceMask?SCENE_COLOR_SPACE_GLSL+'uniform bool textFixedGlow;uniform vec2 wallpaperViewport;uniform float imagePixelFrameReady;uniform sampler2D fieldGlow;':'';
   shader.fragmentShader=wallpaperShader+'uniform vec3 glowInkColor;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
    #ifdef USE_MAP
    vec4 coverage=texture2D(map,vMapUv,${target===material?'-0.5':'0.0'});
    ${coverage}
    #endif
   `);
  };
  target.customProgramCacheKey=()=>target===material?`omnium.packed-text-glow.base.ac.${Number(!!state.imageFrame)}.${Number(!!state.imageFrame?.colorField)}.${Number(state.canonical)}`:state.canonical?'omnium.packed-text-glow.mask.ac':'omnium.packed-text-glow.mask.v3';
 });
}
