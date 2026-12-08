import {PALETTE_CHROMA_THRESHOLD} from '../scene/palette.ts';
import {V3_EDGE_CONTRAST_MODES,type V3EdgeContrast} from './uiEdgeContrast.ts';
import {PIXEL_CONTOUR_TUNING} from './imagePixelContour.ts';
import {activeUiEmissionV4,type UiEmissionV4Settings} from './uiEmissionV4.ts';
export type V3Propagation='separate'|'joint';
export type V3GlowSettings={propagation:V3Propagation;stops:number;uniform:number;spread:number;distribution:number;highlight:number;cap:boolean;sharp:boolean;coreLock:boolean;coreIndependent?:boolean;coreStops?:number;coreUniform?:number;coreLevel?:number;coreLockShape?:'contour';sourceMode?:'rgb'|'hue'|'hueShift';inheritanceMode?:'pixel'|'average';hueShift?:number;hueShiftReverse?:boolean;auraMode?:V3AuraMode;patternMix?:number;patternAccumulationLimit?:number|null;textAccumulationLimit?:number|null;patternIntensityCoupled?:boolean;textEmissionEnabled?:boolean;textureGlowEnabled?:boolean;textureSpread?:number};
export type V3AuraMode='emission'|'pattern'|'mixed';
// Legacy modes remain readable in saved presets. Mixed means full text emission
// plus texture whenever its former mix was nonzero, including at 100%.
export function v3TextEmissionEnabled(glow:V3GlowSettings){return glow.textEmissionEnabled??glow.auraMode!=='pattern';}
export function v3TextureGlowEnabled(glow:V3GlowSettings){return glow.textureGlowEnabled??(glow.auraMode==='pattern'||glow.auraMode==='mixed'&&(glow.patternMix??.5)>0);}
export function v3TextureSpread(glow:V3GlowSettings){return glow.textureSpread??glow.spread;}
export function v3ActiveSpread(glow:V3GlowSettings){return Math.max(v3TextEmissionEnabled(glow)?glow.spread:0,v3TextureGlowEnabled(glow)?v3TextureSpread(glow):0);}
export function v3SpreadDelta(glow:V3GlowSettings,target:'emission'|'texture',spread:number):Partial<V3GlowSettings>{
 return target==='texture'?{textureSpread:spread}:{spread,textureSpread:v3TextureSpread(glow)};
}
export const V3_GLOW_MAX_SPREAD=180;
export const V3_HUE_SHIFT={min:0,max:.5,initial:.2} as const;
export const v3HueShift=(glow:V3GlowSettings)=>glow.sourceMode==='hueShift'?(glow.hueShift??V3_HUE_SHIFT.initial)*(glow.hueShiftReverse?-1:1):0;
export const V3_GLOW_STOPS={min:-4,max:22,step:.1,referenceMax:18} as const;
export const V3_GLOW_UNIFORM={min:0,max:32,step:.05} as const;
export const DEFAULT_V3_GLOW:Readonly<V3GlowSettings>=Object.freeze({propagation:'joint',stops:0,uniform:0,spread:20,distribution:-1,highlight:0,cap:false,sharp:true,coreLock:true});
export function validV3Glow(value:unknown):value is V3GlowSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as V3GlowSettings;
 const range=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).every(k=>k in DEFAULT_V3_GLOW||k==='sourceMode'||k==='inheritanceMode'||k==='hueShift'||k==='hueShiftReverse'||k==='coreLockShape'||k==='coreIndependent'||k==='coreStops'||k==='coreUniform'||k==='coreLevel'||k==='auraMode'||k==='patternMix'||k==='patternAccumulationLimit'||k==='textAccumulationLimit'||k==='patternIntensityCoupled'||k==='textEmissionEnabled'||k==='textureGlowEnabled'||k==='textureSpread')&&
  (p.auraMode===undefined||p.auraMode==='emission'||p.auraMode==='pattern'||p.auraMode==='mixed')&&
  (p.patternMix===undefined||range(p.patternMix,0,1))&&
  (p.textEmissionEnabled===undefined||typeof p.textEmissionEnabled==='boolean')&&
  (p.textureGlowEnabled===undefined||typeof p.textureGlowEnabled==='boolean')&&
  (p.textureSpread===undefined||range(p.textureSpread,0,V3_GLOW_MAX_SPREAD))&&
  (p.patternIntensityCoupled===undefined||typeof p.patternIntensityCoupled==='boolean')&&
  (p.patternAccumulationLimit==null||(Number.isFinite(p.patternAccumulationLimit)&&p.patternAccumulationLimit>=0))&&
  (p.textAccumulationLimit==null||(Number.isFinite(p.textAccumulationLimit)&&p.textAccumulationLimit>=0))&&
  (p.sourceMode===undefined||p.sourceMode==='rgb'||p.sourceMode==='hue'||p.sourceMode==='hueShift')&&
  (p.inheritanceMode===undefined||p.inheritanceMode==='pixel'||p.inheritanceMode==='average')&&
  (p.hueShift===undefined||range(p.hueShift,V3_HUE_SHIFT.min,V3_HUE_SHIFT.max))&&
  (p.hueShiftReverse===undefined||typeof p.hueShiftReverse==='boolean')&&
  (p.coreLockShape===undefined||p.coreLockShape==='contour')&&
  (p.coreIndependent===undefined||typeof p.coreIndependent==='boolean')&&
  (p.coreStops===undefined||range(p.coreStops,V3_GLOW_STOPS.min,V3_GLOW_STOPS.max))&&(p.coreUniform===undefined||range(p.coreUniform,V3_GLOW_UNIFORM.min,V3_GLOW_UNIFORM.max))&&
  (p.coreLevel===undefined||range(p.coreLevel,0,1))&&
  (p.propagation==='separate'||p.propagation==='joint')&&range(p.stops,V3_GLOW_STOPS.min,V3_GLOW_STOPS.max)&&range(p.uniform,V3_GLOW_UNIFORM.min,V3_GLOW_UNIFORM.max)&&range(p.spread,0,V3_GLOW_MAX_SPREAD)&&range(p.distribution,-1,1)&&range(p.highlight,0,1)&&typeof p.cap==='boolean'&&typeof p.sharp==='boolean'&&typeof p.coreLock==='boolean';
}

export type V3CoreMode='protected'|'coupled'|'independent';
export function v3CoreMode(glow:V3GlowSettings):V3CoreMode{return glow.coreLock?'protected':glow.coreIndependent?'independent':'coupled';}
/** Independent values are absolute, never a fraction of the halo's current strength. */
export function v3CoreIntensity(glow:V3GlowSettings){
 return glow.coreIndependent&&!glow.coreLock?{stops:glow.coreStops??0,uniform:glow.coreUniform??0}:{stops:glow.stops,uniform:glow.uniform};
}
// The existing V3 display shoulder, inverted for a display-range slider.
// Scale both source coefficients together so neither can hide a change to the other.
const CORE_KNEE=.76,CORE_SHOULDER=1-CORE_KNEE,CORE_MAX_RADIANCE=2**V3_GLOW_STOPS.max+V3_GLOW_UNIFORM.max;
export function v3CoreLevel(glow:V3GlowSettings){
 if(glow.coreLevel!==undefined)return glow.coreLevel;
 const {stops,uniform}=v3CoreIntensity(glow),p=2**stops+uniform;
 return p<CORE_KNEE?p:1-CORE_SHOULDER**2/(p+CORE_SHOULDER-CORE_KNEE);
}
export function v3CoreRadiance(glow:V3GlowSettings){
 const {stops,uniform}=v3CoreIntensity(glow),gain=2**stops;
 if(v3CoreMode(glow)!=='independent'||glow.coreLevel===undefined)return {gain,uniform};
 const level=glow.coreLevel;
 const peak=level<CORE_KNEE?level:Math.min(CORE_MAX_RADIANCE,CORE_SHOULDER**2/Math.max(1-level,Number.MIN_VALUE)+CORE_KNEE-CORE_SHOULDER);
 const scale=peak/(gain+uniform);
 return {gain:gain*scale,uniform:uniform*scale};
}
export function v3CoreModeDelta(glow:V3GlowSettings,mode:V3CoreMode):Partial<V3GlowSettings>{
 if(mode==='protected')return {coreLock:true,coreIndependent:false};
 if(mode==='coupled')return {coreLock:false,coreIndependent:false};
 // Capture coupled values on first entry so the visible ink does not jump.
 // Entering from protected starts from the neutral gain instead.
 return {coreLock:false,coreIndependent:true,
  coreStops:glow.coreStops??(glow.coreLock?0:glow.stops),
  coreUniform:glow.coreUniform??(glow.coreLock?0:glow.uniform)};
}

export const V3_TEXT_EFFECTS=[['off','Off'],['contour','Contour'],['emboss','Emboss'],['imprint','Imprint']] as const;
export type V3TextEffect=typeof V3_TEXT_EFFECTS[number][0];
export const V3_EDGE_THICKNESS={...PIXEL_CONTOUR_TUNING.width,min:.1} as const;
export const v3EdgeThickness=(settings?:{edgeThickness?:number})=>settings?.edgeThickness??V3_EDGE_THICKNESS.initial;
// Legacy presets used a shared width. Capture that width when either control is edited.
export const v3ContrastThickness=(settings?:{edgeThickness?:number;edgeContrastThickness?:number})=>settings?.edgeContrastThickness??v3EdgeThickness(settings);
export const v3TextThicknessDelta=(settings:UiEmissionSettings,width:number):Partial<UiEmissionSettings>=>({edgeThickness:width,edgeContrastThickness:v3ContrastThickness(settings)});
export const v3TextEffectIndex=(effect?:V3TextEffect)=>Math.max(0,V3_TEXT_EFFECTS.findIndex(([id])=>id===effect));

/** Independent V3 illumination settings. */
export const V3_NEAR_TEXT_RADIUS={min:0,max:12,initial:2,step:.25} as const;
export const v3NearTextRadius=(settings?:{nearTextRadius?:number})=>settings?.nearTextRadius??V3_NEAR_TEXT_RADIUS.initial;
export type UiEmissionSettings={
 glow?:V3GlowSettings;
 textEffect?:V3TextEffect;
 edgeThickness?:number;
 edgeContrastThickness?:number;
 edgeContrast?:V3EdgeContrast;
 edgeContrastStrength?:number;
 enabled:boolean; backgroundMode:'global'|'highlights'|'local'; nearTextRadius?:number; backgroundBrightness:number; backgroundOffset:number;
 visibleColorOnly?:boolean;
 bwThreshold?:number; // legacy V2-relative multiplier
 bwCutoff?:number; // actual normalized brightness and saturation cutoff
 neutralEdgesOnly?:boolean;
 fillGain:number; fillOffset:number; emissionFloor:number; brightnessInheritance:number; paleAmount:number; saturation:number;
};
export const DEFAULT_UI_EMISSION:Readonly<UiEmissionSettings>=Object.freeze({
 enabled:false,backgroundMode:'global',backgroundBrightness:.8,backgroundOffset:0,
 fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1,
});
export const V3_BW_DEFAULT=.09;
// Interpret previously saved multipliers as their actual saturation cutoff.
export const v3BWThreshold=(settings?:UiEmissionSettings)=>settings?.bwCutoff??(settings?.bwThreshold!==undefined?settings.bwThreshold*PALETTE_CHROMA_THRESHOLD:settings?.visibleColorOnly?V3_BW_DEFAULT:0);
export const v3NeutralThreshold=(settings?:UiEmissionSettings)=>v3BWThreshold(settings)||V3_BW_DEFAULT;
export function v3NeutralEdges(settings?:UiEmissionSettings){return !!settings?.neutralEdgesOnly;}
export type ActiveUiEmission=UiEmissionSettings&{v4?:UiEmissionV4Settings};
// Common presentation settings, not a dependency on V3 illumination math.
export function activeUiEmission(p?:{uiEmission?:UiEmissionSettings;uiEmissionV4?:UiEmissionV4Settings}):ActiveUiEmission|undefined{
 const v4=activeUiEmissionV4(p);
 return v4?{...DEFAULT_UI_EMISSION,enabled:true,backgroundMode:v4.backgroundMode,backgroundBrightness:v4.backgroundBrightness,saturation:v4.saturation,v4}:p?.uiEmission?.enabled?p.uiEmission:undefined;
}
/** Resolve legacy saved settings without re-enabling the retired source cap. */
export function resolveV3Glow(glow?:Partial<V3GlowSettings>):V3GlowSettings{return {...DEFAULT_V3_GLOW,...glow,cap:false};}
export function activeV3Glow(p?:ActiveUiEmission):V3GlowSettings|undefined{return p?.enabled&&!p.v4?resolveV3Glow(p.glow):undefined;}
export function validUiEmission(value:unknown):value is UiEmissionSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as UiEmissionSettings;
 const inRange=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).every(key=>key in DEFAULT_UI_EMISSION||key==='glow'||key==='textEffect'||key==='edgeThickness'||key==='edgeContrastThickness'||key==='edgeContrast'||key==='edgeContrastStrength'||key==='nearTextRadius'||key==='visibleColorOnly'||key==='bwThreshold'||key==='bwCutoff'||key==='neutralEdgesOnly')&&(p.neutralEdgesOnly===undefined||typeof p.neutralEdgesOnly==='boolean')&&(p.visibleColorOnly===undefined||typeof p.visibleColorOnly==='boolean')&&(p.bwThreshold===undefined||inRange(p.bwThreshold,0,1))&&(p.bwCutoff===undefined||inRange(p.bwCutoff,0,1))&&(p.glow===undefined||validV3Glow(p.glow))&&
  (p.textEffect===undefined||V3_TEXT_EFFECTS.some(([id])=>id===p.textEffect))&&
  (p.edgeThickness===undefined||inRange(p.edgeThickness,V3_EDGE_THICKNESS.min,V3_EDGE_THICKNESS.max))&&
  (p.edgeContrastThickness===undefined||inRange(p.edgeContrastThickness,V3_EDGE_THICKNESS.min,V3_EDGE_THICKNESS.max))&&
  (p.edgeContrast===undefined||V3_EDGE_CONTRAST_MODES.some(([id])=>id===p.edgeContrast))&&
  (p.edgeContrastStrength===undefined||inRange(p.edgeContrastStrength,0,1))&&
  typeof p.enabled==='boolean'&&(p.backgroundMode==='global'||p.backgroundMode==='highlights'||p.backgroundMode==='local')&&
  (p.nearTextRadius===undefined||inRange(p.nearTextRadius,V3_NEAR_TEXT_RADIUS.min,V3_NEAR_TEXT_RADIUS.max))&&
  inRange(p.backgroundBrightness,0,1)&&inRange(p.backgroundOffset,0,1)&&inRange(p.fillGain,0,2)&&inRange(p.fillOffset,0,1)&&
  inRange(p.emissionFloor,0,1)&&inRange(p.brightnessInheritance,0,1)&&inRange(p.paleAmount,0,.99)&&inRange(p.saturation,0,2);
}
/** No fixed knee: a monotone shoulder maps full intensity to the reserved ceiling. */
export function uiBackgroundPeak(peak:number,brightness:number,offset:number,highlights:boolean){
 const b=highlights?(brightness===0?0:peak*brightness/(brightness+(1-brightness)*peak)):peak*brightness;
 return brightness*offset+(1-offset)*b;
}
export function uiEmissionPower(peak:number,floor:number,inheritance:number){
 return (1-inheritance)+inheritance*(floor+(1-floor)*peak);
}
// Saturate the existing hue without changing its peak brightness.
export function v3HueRGB(rgb:readonly number[]){
 const hi=Math.max(...rgb),lo=Math.min(...rgb);
 return hi>lo?rgb.map(v=>(v-lo)*hi/(hi-lo)):rgb.slice();
}
// Weight the move toward pure hue by the source's own saturation.
 // Algebraic form of mix(rgb, rawHue(rgb), saturation): no unstable
 // division by near-zero chroma. Saturation becomes s*(2-s).
export function v3GlowHueRGB(rgb:readonly number[]){
 const hi=Math.max(...rgb),lo=Math.min(...rgb);
 if(hi<=0||hi===lo)return rgb.slice();
 const gain=1+lo/hi;
 return rgb.map(v=>hi-(hi-v)*gain);
}
// Rotate display-space HSV hue on its circle, retaining both extrema.
export function v3RotateHueRGB(rgb:readonly number[],shift:number){
 if(!shift)return rgb.slice();
 const [r,g,b]=rgb,hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
 if(d<=0)return rgb.slice();
 const h=hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4;
 const t=(h+6+shift*6)%6;
 return [0,4,2].map(offset=>lo+d*Math.max(0,Math.min(1,Math.abs((t+offset)%6-3)-1)));
}
// Sample only the inherited emitter color, never glyph coverage or destination RGB.
 // Four bilinear taps at half-texel offsets give a centered separable tent:
 // at a texel center its weights are [1,2,1] / 4 on each axis.
export const v3EmissionInheritanceGLSL=`
 vec3 v3InheritedEmission(sampler2D source,vec2 uv,bool average){
  if(!average)return texture(source,uv).rgb;
  vec2 d=.5/vec2(textureSize(source,0));
  return .25*(texture(source,uv+vec2(-d.x,-d.y)).rgb+texture(source,uv+vec2(d.x,-d.y)).rgb
             +texture(source,uv+vec2(-d.x,d.y)).rgb+texture(source,uv+vec2(d.x,d.y)).rgb);
 }
`;
export const v3HueSourceGLSL=`
 vec3 v3HueSource(vec3 rgb,bool hueOnly){
  if(!hueOnly)return rgb;
  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b));
  return hi>lo?(rgb-vec3(lo))*(hi/(hi-lo)):rgb;
 }
 // Keep the original raw-hue function available to independent edge contrast.
 vec3 v3HueSource(vec3 rgb,bool hueOnly,float hueShift){
  if(!hueOnly&&hueShift==0.0)return rgb;
  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b)),d=hi-lo;
  if(d<=0.0)return rgb;
  if(hueOnly)return vec3(hi)-(vec3(hi)-rgb)*(1.0+lo/hi);
  float h=hi==rgb.r?(rgb.g-rgb.b)/d:hi==rgb.g?(rgb.b-rgb.r)/d+2.0:(rgb.r-rgb.g)/d+4.0;
  vec3 unit=clamp(abs(mod(vec3(h+6.0*hueShift)+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
  return vec3(lo)+d*unit;
 }
`;
/** Actual normalized peak and relative chroma thresholds, independent of V2.
 * Input is original display RGB before saturation, lift or gain. */
export function uiVisibleColorSource(rgb:readonly number[],enabled:boolean,threshold=V3_BW_DEFAULT){
 if(!enabled||threshold<=0)return rgb.slice();
 const peak=Math.max(...rgb),low=Math.min(...rgb);
 if(threshold<1&&peak>=threshold&&peak-low>=peak*threshold)return rgb.slice();
 return [peak,peak,peak];
}
export const uiVisibleChromaticGLSL=`
 bool uiVisibleChromatic(vec3 rgb,float threshold){
  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b));
  return threshold<1.0&&hi>=threshold&&hi-lo>=hi*threshold;
 }
`;
export const uiEmissionMathGLSL=`
 ${uiVisibleChromaticGLSL}
 float uiPeak(vec3 rgb){return max(rgb.r,max(rgb.g,rgb.b));}
 vec3 uiVisibleColorSource(vec3 rgb,float threshold){
  if(threshold<=0.0)return rgb;
  return uiVisibleChromatic(rgb,threshold)?rgb:vec3(uiPeak(rgb));
 }
 vec3 uiSetPeak(vec3 rgb,float target){
  float peak=uiPeak(rgb);
  return peak>0.0?rgb*(target/peak):vec3(target);
 }
 vec3 uiBackground(vec3 rgb,vec3 tuning){
  float peak=uiPeak(rgb),brightness=tuning.x,offset=tuning.y;
  float mapped=tuning.z>.5?(brightness>0.0?peak*brightness/(brightness+(1.0-brightness)*peak):0.0):peak*brightness;
  return uiSetPeak(rgb,brightness*offset+(1.0-offset)*mapped);
 }
 vec3 uiEmissionSource(vec3 rgb,vec2 tuning){
  float peak=uiPeak(rgb);
  float power=mix(1.0,mix(tuning.x,1.0,peak),tuning.y);
  return uiSetPeak(rgb,power);
 }
`;
