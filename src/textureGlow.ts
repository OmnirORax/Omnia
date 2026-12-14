import {acSourceTuning,acSourceInkGLSL,acMaterialInkGLSL,acMaterialUniforms} from './properties/acSourceInk.ts';
import {acEdgeContrastGLSL} from './properties/uiEdgeContrast.ts';
import {motifMapped,effectiveMotifGlow,effectivePaintTuning,effectiveInkMaterial,effectiveContourWidth} from './scene/imageV2Settings.ts';
import {acquireTextWallpaper,screenSpatialPalette} from './scene/documentWallpaper.ts';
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
/** Store a bounded inward distance in the spare blue channel of the existing
 * packed label texture. Coverage-weighting keeps empty texels out of the
 * distance average when the GPU minifies the glyph. No width-dependent bake. */
export function packWorldContourDistance(data:Uint8ClampedArray,width:number,height:number){
 if(data.length!==width*height*4)throw Error('Mismatched contour coverage');
 const unit=63,stride=width*4;
 for(let i=0;i<data.length;i+=4)data[i+2]=data[i]===255?255:Math.round(data[i]*unit/255);
 // Separable square-neighborhood distance, matching the inward direction of
 // the document erosion. Two raster sweeps propagate only the bounded distance.
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*stride+x*4+2;
  let v=data[i];
  if(x>0)v=Math.min(v,data[i-4]+unit);else v=Math.min(v,unit);
  if(y>0){
   v=Math.min(v,data[i-stride]+unit);
   if(x>0)v=Math.min(v,data[i-stride-4]+unit);
   if(x+1<width)v=Math.min(v,data[i-stride+4]+unit);
  }else v=Math.min(v,unit);
  data[i]=v;
 }
 for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){
  const i=y*stride+x*4+2;
  let v=data[i];
  if(x+1<width)v=Math.min(v,data[i+4]+unit);else v=Math.min(v,unit);
  if(y+1<height){
   v=Math.min(v,data[i+stride]+unit);
   if(x>0)v=Math.min(v,data[i+stride-4]+unit);
   if(x+1<width)v=Math.min(v,data[i+stride+4]+unit);
  }else v=Math.min(v,unit);
  data[i]=v;
 }
 for(let i=0;i<data.length;i+=4)data[i+2]=Math.round(data[i+2]*data[i]/255);
}
const wallpaperViewport={value:new T.Vector2(1,1)},emissionViewport={value:new T.Vector2(1,1)};
export function bindTextEmissionViewport(width:number,height:number){emissionViewport.value.set(width,height);}
export type WorldLabelEmission={settings?:ACGlowSettings;strength:number};
export function bindTextWallpaper(width:number,height:number){
 wallpaperViewport.value.set(width,height);
}
const emptyPattern=new T.DataTexture(new Uint8Array([255,255,255,255]),1,1);emptyPattern.needsUpdate=true;
type State={sourceMaterial:{value:T.Vector4};sourceBlackOnly:{value:boolean};sourceColor:{value:T.Vector3};sourceHasColor:{value:boolean};glowMaterial:{value:T.Vector4};glowBlackOnly:{value:boolean};inkMaterial:{value:T.Vector4};brightness:{value:number};contourSource:{value:T.Vector4};contourMaterial:{value:T.Vector4};contourColor:{value:T.Vector3};contourHasColor:{value:boolean};contourTuning:{value:T.Vector3};contourFillOpacity:{value:number};contourMapped:boolean;canonical:boolean;authoredStrength:number;emission:WorldLabelEmission;acEnabled:{value:boolean};acLocked:{value:boolean};acCap:{value:boolean};acTuning:{value:T.Vector4};imageFrame?:ReturnType<typeof acquireTextWallpaper>;fixedGlow:{value:boolean};manualFill:{value:boolean};textMapped:boolean;glowMapped:boolean;patternSource:boolean;patternContour:boolean;patternGlow:boolean;detail:{value:number};color:{value:T.Color};paletteKey?:string};
const sizes=new WeakMap<T.Material,State>();
export function worldLabelEmission(material:T.Material):WorldLabelEmission|undefined{const state=sizes.get(material);return state?.canonical?state.emission:undefined;}
export function updateTextureGlowStrength(material:T.Material,strength:number){const state=sizes.get(material);if(!state?.canonical)return;state.authoredStrength=strength;state.emission.strength=state.emission.settings&&!state.fixedGlow.value?1:strength;}
export function updateTextureGlowSize(material:T.MeshBasicMaterial){
 const state=sizes.get(material),image=material.map?.image as {width:number;height:number}|undefined;
 if(state&&image)state.detail.value=TEXT_STEM_PIXELS/Math.max(1,image.height);
}
export function updateTextureGlowColor(material:T.Material,color:T.ColorRepresentation){sizes.get(material)?.color.value.set(color);}
export function updateTextureTextPalette(material:T.Material,palette?:TextPalette,fixedGlow=false,manualFill=false,_inactiveFieldPalette?:TextPalette,textContour=false,patternSource=false,patternContour=false,patternGlow=false){
 const state=sizes.get(material);if(!state)return false;
 const emission=activeUiEmission(palette),glow=effectiveMotifGlow(palette,'textGlow',!fixedGlow);
 const tuning=effectivePaintTuning(palette,'text',!manualFill),inkMaterial=tuning.material,fallback=acSourceTuning(emission),profile=inkMaterial??fallback,uniforms=acMaterialUniforms(profile,inkMaterial);
 const ac=acCoreSettings(emission&&{...emission,glow,paleAmount:inkMaterial?.paleAmount??emission.paleAmount});
 state.sourceMaterial.value.set(...uniforms.source);state.sourceBlackOnly.value=profile.neutralBlackOnly;state.sourceColor.value.set(...uniforms.color);state.sourceHasColor.value=uniforms.hasColor;
 state.glowMaterial.value.set(...acMaterialUniforms(fallback).source);state.glowBlackOnly.value=fallback.neutralBlackOnly;state.inkMaterial.value.set(...uniforms.ink);
 state.brightness.value=tuning.brightness;
 const contour=effectivePaintTuning(palette,'textContour'),contourProfile=effectiveInkMaterial(palette,'textContour');
 const contourUniforms=acMaterialUniforms(contourProfile,contourProfile),contourActive=!!palette&&textContour&&contour.transparency<1;
 state.contourSource.value.set(...contourUniforms.source);state.contourMaterial.value.set(...contourUniforms.ink);state.contourColor.value.set(...contourUniforms.color);state.contourHasColor.value=contourUniforms.hasColor;
 state.contourTuning.value.set(effectiveContourWidth(palette,'world'),contour.brightness,contourActive?1-contour.transparency:0);
 state.contourFillOpacity.value=contourActive?1-tuning.transparency:1;
 state.contourMapped=motifMapped(palette,'textContour');
 state.acEnabled.value=ac.enabled;state.acLocked.value=ac.locked;state.acCap.value=ac.cap;state.acTuning.value.set(...ac.tuning);
 state.fixedGlow.value=fixedGlow;
 if(state.canonical){state.emission.settings=effectiveMotifGlow(palette,'textGlow',!fixedGlow);updateTextureGlowStrength(material,state.authoredStrength);}
 state.manualFill.value=manualFill;
 state.textMapped=motifMapped(palette,'text');
 state.glowMapped=motifMapped(palette,'textGlow');
 state.patternSource=patternSource;state.patternContour=patternContour;state.patternGlow=patternGlow;
 const includePattern=patternSource||patternContour||patternGlow;
 const sourcePalette=palette?(includePattern?palette:screenSpatialPalette({...palette,debugPattern:undefined})):undefined;
 const key=palette?JSON.stringify([palette,patternSource,patternContour,patternGlow]):'';if(state.paletteKey===key)return contourActive;
 const previous=state.imageFrame;
 state.imageFrame=sourcePalette?acquireTextWallpaper(sourcePalette,true,true):undefined;
 if(!!previous!==!!state.imageFrame||!!previous?.colorField!==!!state.imageFrame?.colorField)material.needsUpdate=true;
 previous?.release();state.paletteKey=key;return contourActive;
}
/** World text uses its existing coverage with canonical AC source colors. */
export function packedTextureGlow(material:T.MeshBasicMaterial,canonical=false){
 const state:State={sourceMaterial:{value:new T.Vector4(1,0,1,0)},sourceBlackOnly:{value:false},sourceColor:{value:new T.Vector3()},sourceHasColor:{value:false},glowMaterial:{value:new T.Vector4(1,0,1,0)},glowBlackOnly:{value:false},inkMaterial:{value:new T.Vector4()},brightness:{value:1},contourSource:{value:new T.Vector4(1,0,1,0)},contourMaterial:{value:new T.Vector4()},contourColor:{value:new T.Vector3()},contourHasColor:{value:false},contourTuning:{value:new T.Vector3(1,1,0)},contourFillOpacity:{value:1},contourMapped:false,canonical,authoredStrength:0,emission:{strength:0},acEnabled:{value:false},acLocked:{value:true},acCap:{value:false},acTuning:{value:new T.Vector4(1,0,0,0)},fixedGlow:{value:false},manualFill:{value:false},textMapped:false,glowMapped:false,patternSource:false,patternContour:false,patternGlow:false,detail:{value:0},color:{value:material.color.clone()}};
 material.addEventListener('dispose',()=>{state.imageFrame?.release();state.imageFrame=undefined;});
 sizes.set(material,state);updateTextureGlowSize(material);declareGlowDetail(material,state.detail);
 attachMaterialCoverage(material,target=>{
  const before=target.onBeforeCompile;
  target.onBeforeCompile=(shader,renderer)=>{
   before.call(target,shader,renderer);
   shader.uniforms.glowInkColor=state.color;
   shader.uniforms.textContourFillOpacity=state.contourFillOpacity;
   const sourceMask=target!==material&&state.canonical;
   const imagePixels=target===material&&!!state.imageFrame;
   if(sourceMask)Object.assign(shader.uniforms,{textGlowMaterial:state.glowMaterial,textGlowBlackOnly:state.glowBlackOnly,textFixedGlow:state.fixedGlow,wallpaperViewport:emissionViewport,
    imagePixelFrameReady:{get value(){return Number(!!state.imageFrame?.colorTextures);}},
    fieldGlow:{get value(){return state.imageFrame?.colorTextures?.[state.patternGlow?0:state.glowMapped?2:1]??emptyPattern;}}});
   if(imagePixels){
    Object.assign(shader.uniforms,{textSourceMaterial:state.sourceMaterial,textSourceBlackOnly:state.sourceBlackOnly,textSourceColor:state.sourceColor,textSourceHasColor:state.sourceHasColor,textGlowMaterial:state.glowMaterial,textGlowBlackOnly:state.glowBlackOnly,textInkMaterial:state.inkMaterial,textACBrightness:state.brightness,textACEnabled:state.acEnabled,textACLocked:state.acLocked,textACCap:state.acCap,textACTuning:state.acTuning,
     textFixedGlow:state.fixedGlow,textManualFill:state.manualFill,wallpaperViewport,
     textContourSource:state.contourSource,textContourMaterial:state.contourMaterial,textContourColor:state.contourColor,textContourHasColor:state.contourHasColor,textContourTuning:state.contourTuning,
     textContourSameSource:{get value(){return (state.patternSource?0:state.textMapped?2:1)===(state.patternContour?0:state.contourMapped?2:1);}},
     fieldContour:{get value(){return state.imageFrame?.colorTextures?.[state.patternContour?0:state.contourMapped?2:1]??emptyPattern;}},
     imagePixelFrameReady:{get value(){return Number(!!state.imageFrame?.colorTextures);}},
     fieldFill:{get value(){return state.imageFrame?.colorTextures?.[state.patternSource?0:state.textMapped?2:1]??emptyPattern;}},
     fieldGlow:{get value(){return state.imageFrame?.colorTextures?.[state.patternGlow?0:state.glowMapped?2:1]??emptyPattern;}},
    });
   }
   const coverage=target===material?`
    float clean=coverage.r;
    float halo=${state.canonical?'0.0':'max(0.0,coverage.g-clean)'};
    vec3 ink=diffuseColor.rgb,glow=glowInkColor;
    ${imagePixels?`float contourAlpha=0.0;vec3 contourInk=vec3(0.0);
    if(imagePixelFrameReady>.5){
     vec2 screenUV=gl_FragCoord.xy/wallpaperViewport;
     vec3 rawInk=texture2D(fieldFill,screenUV).rgb,sourceRaw=textSourceHasColor?textSourceColor:rawInk,sourceInk=sourceRaw;
     if(!textManualFill){sourceInk=acSourceInk(sourceRaw,textSourceMaterial,textSourceBlackOnly);ink=linearColour(sourceInk);}
     if(!textFixedGlow)glow=linearColour(acSourceInk(texture2D(fieldGlow,screenUV).rgb,textGlowMaterial,textGlowBlackOnly));
     if(textACEnabled&&(!textACLocked||(!textManualFill&&textACTuning.w>0.0)))
      ink=acCoreInk(displayColour(ink),textACLocked,textACTuning.x,textACTuning.y,textACCap,textACTuning.z,textManualFill?0.0:textACTuning.w);
     if(textACBrightness!=1.0)ink=linearColour(clamp(displayColour(ink)*textACBrightness,0.0,1.0));
     if(!textManualFill&&any(notEqual(textInkMaterial.yz,vec2(0.0)))){bool neutral=uiNeutralEffect(sourceRaw,textSourceMaterial.w>0.0?textSourceMaterial.w:.09,textSourceBlackOnly);if(!(int(textInkMaterial.w)>=2&&neutral))ink=linearColour(acOffsetInk(displayColour(ink),sourceInk,textInkMaterial.yz,neutral&&textSourceMaterial.w>0.0));}
     if(textContourTuning.z>0.0&&clean>0.0){
      float distance=max(1.0,coverage.b*255.0/(63.0*clean));
      contourAlpha=clean*clamp(textContourTuning.x+1.0-distance,0.0,1.0)*textContourTuning.z;
      if(contourAlpha>0.0){
       vec3 contourRaw=textContourSameSource?rawInk:texture2D(fieldContour,screenUV).rgb;
       contourInk=linearColour(acMaterialInk(contourRaw,textContourSource,textContourMaterial,textContourColor,textContourHasColor,textContourTuning.y));
      }
     }
    }`:''}
    halo*=step(${TEXT_EMISSION_THRESHOLD},max(glow.r,max(glow.g,glow.b)));
    ${imagePixels?`clean=(clean-contourAlpha)*textContourFillOpacity;halo*=textContourFillOpacity;
    float total=clean+halo+contourAlpha;
    diffuseColor.rgb=(ink*clean+glow*halo+contourInk*contourAlpha)/max(total,.00001);`:`float total=clean+halo;
    diffuseColor.rgb=(ink*clean+glow*halo)/max(total,.00001);`}
    diffuseColor.a*=total;
   `:sourceMask?`diffuseColor.a*=coverage.r*textContourFillOpacity;
    diffuseColor.rgb=glowInkColor;
    if(!textFixedGlow&&imagePixelFrameReady>.5)diffuseColor.rgb=linearColour(acSourceInk(texture2D(fieldGlow,gl_FragCoord.xy/wallpaperViewport).rgb,textGlowMaterial,textGlowBlackOnly));
   `:'diffuseColor.a*=coverage.r*textContourFillOpacity;';
   const sourceMath=SCENE_COLOR_SPACE_GLSL+uiEmissionMathGLSL+acSourceInkGLSL+'uniform vec4 textGlowMaterial;uniform bool textGlowBlackOnly;\n';
   const wallpaperShader=imagePixels?sourceMath+acEmissionCompositeGLSL+acEdgeContrastGLSL+acMaterialInkGLSL+`uniform bool textACEnabled,textACLocked,textACCap,textSourceBlackOnly,textSourceHasColor,textContourHasColor;uniform vec4 textACTuning,textSourceMaterial,textInkMaterial;uniform vec3 textSourceColor,textContourColor;uniform float textACBrightness;uniform vec2 wallpaperViewport;
    uniform bool textFixedGlow,textManualFill,textContourSameSource;uniform float imagePixelFrameReady;uniform sampler2D fieldFill,fieldGlow,fieldContour;
    uniform vec4 textContourSource,textContourMaterial;uniform vec3 textContourTuning;`:sourceMask?sourceMath+'uniform bool textFixedGlow;uniform vec2 wallpaperViewport;uniform float imagePixelFrameReady;uniform sampler2D fieldGlow;':'';
   shader.fragmentShader=wallpaperShader+'uniform vec3 glowInkColor;uniform float textContourFillOpacity;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
    #ifdef USE_MAP
    vec4 coverage=texture2D(map,vMapUv,${target===material?'-0.5':'0.0'});
    ${coverage}
    #endif
   `);
  };
  target.customProgramCacheKey=()=>target===material?`omnium.packed-text-glow.base.ac.${Number(!!state.imageFrame)}.${Number(!!state.imageFrame?.colorField)}.${Number(state.canonical)}`:state.canonical?'omnium.packed-text-glow.mask.ac':'omnium.packed-text-glow.mask.v3';
 });
}
