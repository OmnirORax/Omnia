import {persistedKeys} from '../core/persistedKeys.ts';
import {PALETTE_CHROMA_THRESHOLD} from '../scene/palette.ts';
import {validEdgeContrast,type ACEdgeContrast,type EdgeGapSettings} from './uiEdgeContrast.ts';
import {PIXEL_CONTOUR_TUNING} from './imagePixelContour.ts';
export type ACPropagation='separate'|'joint';
export type ACGlowNeutralFilter={cutoff:number;blackOnly:boolean;exclude:boolean};
export type ACGlowColorLimit={enabled:boolean;saturation:number;brightness:number};
export const DEFAULT_GLOW_COLOR_LIMIT:Readonly<ACGlowColorLimit>=Object.freeze({enabled:false,saturation:1,brightness:1});
export function validACColorLimit(value:unknown):value is ACGlowColorLimit{
 if(!value||typeof value!=='object'||Object.keys(value).length!==3)return false;
 const limit=value as ACGlowColorLimit;
 return typeof limit.enabled==='boolean'&&[limit.saturation,limit.brightness].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
}
export type ACGlowSettings={propagation:ACPropagation;stops:number;uniform:number;spread:number;distribution:number;highlight:number;cap:boolean;sharp:boolean;coreLock:boolean;coreIndependent?:boolean;coreStops?:number;coreUniform?:number;coreLevel?:number;coreProtected?:{gain:number;uniform:number;highlight:number};coreLockShape?:'contour';sourceMode?:'rgb'|'hue'|'hueShift';inheritanceMode?:'pixel'|'average';rawHueStrength?:number;hueShift?:number;hueShiftReverse?:boolean;auraMode?:ACAuraMode;patternMix?:number;patternAccumulationLimit?:number|null;textAccumulationLimit?:number|null;patternIntensityCoupled?:boolean;textEmissionEnabled?:boolean;textureGlowEnabled?:boolean;textureSpread?:number;neutralFilter?:ACGlowNeutralFilter;colorLimit?:ACGlowColorLimit;clipInterior?:boolean;clipInteriorMode?:'native'|'spatial'};
export type ACAuraMode='emission'|'pattern'|'mixed';
// Legacy modes remain readable in saved presets. Mixed means full text emission
// plus texture whenever its former mix was nonzero, including at 100%.
export function acTextEmissionEnabled(glow:ACGlowSettings){return glow.textEmissionEnabled??glow.auraMode!=='pattern';}
export function acTextureGlowEnabled(glow:ACGlowSettings){return glow.textureGlowEnabled??(glow.auraMode==='pattern'||glow.auraMode==='mixed'&&(glow.patternMix??.5)>0);}
export function acTextureSpread(glow:ACGlowSettings){return glow.textureSpread??glow.spread;}
export function acActiveSpread(glow:ACGlowSettings){return Math.max(acTextEmissionEnabled(glow)?glow.spread:0,acTextureGlowEnabled(glow)?acTextureSpread(glow):0);}
export function acSpreadDelta(glow:ACGlowSettings,target:'emission'|'texture',spread:number):Partial<ACGlowSettings>{
 return target==='texture'?{textureSpread:spread}:{spread,textureSpread:acTextureSpread(glow)};
}
export const AC_GLOW_MAX_SPREAD=180;
export const AC_RAW_HUE_STRENGTH={min:0,max:1,initial:1} as const;
export const acRawHueStrength=(glow:ACGlowSettings)=>glow.sourceMode==='hue'?(glow.rawHueStrength??AC_RAW_HUE_STRENGTH.initial):0;
export const AC_HUE_SHIFT={min:0,max:.5,initial:.2} as const;
// Render-only carrier offset, never part of a persisted glow profile.
export type ACGlowRenderSettings=ACGlowSettings&{renderHueOffset?:number};
export const acHueShift=(glow:ACGlowRenderSettings)=>{
 const shift=(glow.sourceMode==='hueShift'?(glow.hueShift??AC_HUE_SHIFT.initial)*(glow.hueShiftReverse?-1:1):0)+(glow.renderHueOffset??0);
 return shift>.5?shift-1:shift<-.5?shift+1:shift;
};
export const AC_GLOW_STOPS={min:-4,max:22,step:.1,referenceMax:18} as const;
export const AC_GLOW_UNIFORM={min:0,max:32,step:.05} as const;
export const DEFAULT_AC_GLOW:Readonly<ACGlowSettings>=Object.freeze({propagation:'joint',stops:0,uniform:0,spread:20,distribution:-1,highlight:0,cap:false,sharp:true,coreLock:true});
const glowKeys=persistedKeys<ACGlowSettings>()(['propagation','stops','uniform','spread','distribution','highlight','cap','sharp','coreLock','sourceMode','inheritanceMode','rawHueStrength','hueShift','hueShiftReverse','coreLockShape','coreIndependent','coreStops','coreUniform','coreLevel','coreProtected','auraMode','patternMix','patternAccumulationLimit','textAccumulationLimit','patternIntensityCoupled','textEmissionEnabled','textureGlowEnabled','textureSpread','neutralFilter','colorLimit','clipInterior','clipInteriorMode']);
export function validACGlow(value:unknown):value is ACGlowSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as ACGlowSettings;
 const range=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).every(key=>glowKeys.includes(key))&&
  (p.colorLimit===undefined||validACColorLimit(p.colorLimit))&&
  (p.clipInterior===undefined||typeof p.clipInterior==='boolean')&&
  (p.clipInteriorMode===undefined||p.clipInteriorMode==='native'||p.clipInteriorMode==='spatial')&&
  (p.neutralFilter===undefined||!!p.neutralFilter&&typeof p.neutralFilter==='object'&&Object.keys(p.neutralFilter).length===3&&range(p.neutralFilter.cutoff,0,1)&&typeof p.neutralFilter.blackOnly==='boolean'&&typeof p.neutralFilter.exclude==='boolean')&&
  (p.auraMode===undefined||p.auraMode==='emission'||p.auraMode==='pattern'||p.auraMode==='mixed')&&
  (p.patternMix===undefined||range(p.patternMix,0,1))&&
  (p.textEmissionEnabled===undefined||typeof p.textEmissionEnabled==='boolean')&&
  (p.textureGlowEnabled===undefined||typeof p.textureGlowEnabled==='boolean')&&
  (p.textureSpread===undefined||range(p.textureSpread,0,AC_GLOW_MAX_SPREAD))&&
  (p.patternIntensityCoupled===undefined||typeof p.patternIntensityCoupled==='boolean')&&
  (p.patternAccumulationLimit==null||(Number.isFinite(p.patternAccumulationLimit)&&p.patternAccumulationLimit>=0))&&
  (p.textAccumulationLimit==null||(Number.isFinite(p.textAccumulationLimit)&&p.textAccumulationLimit>=0))&&
  (p.sourceMode===undefined||p.sourceMode==='rgb'||p.sourceMode==='hue'||p.sourceMode==='hueShift')&&
  // Retired inheritance experiment may still exist in saved workspaces/presets.
  (p.inheritanceMode===undefined||p.inheritanceMode==='pixel'||p.inheritanceMode==='average')&&
  (p.rawHueStrength===undefined||range(p.rawHueStrength,AC_RAW_HUE_STRENGTH.min,AC_RAW_HUE_STRENGTH.max))&&
  (p.hueShift===undefined||range(p.hueShift,AC_HUE_SHIFT.min,AC_HUE_SHIFT.max))&&
  (p.hueShiftReverse===undefined||typeof p.hueShiftReverse==='boolean')&&
  (p.coreLockShape===undefined||p.coreLockShape==='contour')&&
  (p.coreIndependent===undefined||typeof p.coreIndependent==='boolean')&&
  (p.coreStops===undefined||range(p.coreStops,AC_GLOW_STOPS.min,AC_GLOW_STOPS.max))&&(p.coreUniform===undefined||range(p.coreUniform,AC_GLOW_UNIFORM.min,AC_GLOW_UNIFORM.max))&&
  (p.coreLevel===undefined||range(p.coreLevel,0,1))&&
  (p.coreProtected===undefined||!!p.coreProtected&&typeof p.coreProtected==='object'&&Object.keys(p.coreProtected).length===3&&range(p.coreProtected.gain,0,CORE_MAX_RADIANCE)&&range(p.coreProtected.uniform,0,CORE_MAX_RADIANCE)&&range(p.coreProtected.highlight,0,1))&&
  (p.propagation==='separate'||p.propagation==='joint')&&range(p.stops,AC_GLOW_STOPS.min,AC_GLOW_STOPS.max)&&range(p.uniform,AC_GLOW_UNIFORM.min,AC_GLOW_UNIFORM.max)&&range(p.spread,0,AC_GLOW_MAX_SPREAD)&&range(p.distribution,-1,1)&&range(p.highlight,0,1)&&typeof p.cap==='boolean'&&typeof p.sharp==='boolean'&&typeof p.coreLock==='boolean';
}

export type ACCoreMode='protected'|'protectedCurrent'|'coupled'|'independent';
export function acCoreMode(glow:ACGlowSettings):ACCoreMode{return glow.coreProtected?'protectedCurrent':glow.coreLock?'protected':glow.coreIndependent?'independent':'coupled';}
export function acCoreHighlight(glow:ACGlowSettings){return glow.coreProtected?.highlight??glow.highlight;}
/** Independent values are absolute, never a fraction of the halo's current strength. */
export function acCoreIntensity(glow:ACGlowSettings){
 return glow.coreIndependent&&!glow.coreLock?{stops:glow.coreStops??0,uniform:glow.coreUniform??0}:{stops:glow.stops,uniform:glow.uniform};
}
// The existing AC display shoulder, inverted for a display-range slider.
// Scale both source coefficients together so neither can hide a change to the other.
const CORE_KNEE=.76,CORE_SHOULDER=1-CORE_KNEE,CORE_MAX_RADIANCE=2**AC_GLOW_STOPS.max+AC_GLOW_UNIFORM.max;
export function acCoreLevel(glow:ACGlowSettings){
 if(glow.coreLevel!==undefined)return glow.coreLevel;
 const {stops,uniform}=acCoreIntensity(glow),p=2**stops+uniform;
 return p<CORE_KNEE?p:1-CORE_SHOULDER**2/(p+CORE_SHOULDER-CORE_KNEE);
}
export function acCoreRadiance(glow:ACGlowSettings){
 if(glow.coreProtected){const {gain,uniform}=glow.coreProtected;return {gain,uniform};}
 const {stops,uniform}=acCoreIntensity(glow),gain=2**stops;
 if(acCoreMode(glow)!=='independent'||glow.coreLevel===undefined)return {gain,uniform};
 const level=glow.coreLevel;
 const peak=level<CORE_KNEE?level:Math.min(CORE_MAX_RADIANCE,CORE_SHOULDER**2/Math.max(1-level,Number.MIN_VALUE)+CORE_KNEE-CORE_SHOULDER);
 const scale=peak/(gain+uniform);
 return {gain:gain*scale,uniform:uniform*scale};
}
export function acCoreModeDelta(glow:ACGlowSettings,mode:ACCoreMode):Partial<ACGlowSettings>{
 if(mode==='protected')return {coreLock:true,coreIndependent:false,coreProtected:undefined};
 if(mode==='protectedCurrent')return {coreLock:glow.coreLock,coreIndependent:false,coreProtected:{...(glow.coreLock?{gain:1,uniform:0}:acCoreRadiance(glow)),highlight:acCoreHighlight(glow)}};
 if(mode==='coupled')return {coreLock:false,coreIndependent:false,coreProtected:undefined};
 // Capture coupled values on first entry so the visible ink does not jump.
 // Entering from protected starts from the neutral gain instead.
 return {coreLock:false,coreIndependent:true,coreProtected:undefined,
  coreStops:glow.coreStops??(glow.coreLock?0:glow.stops),
  coreUniform:glow.coreUniform??(glow.coreLock?0:glow.uniform)};
}

export const AC_TEXT_EFFECTS=[['off','Off'],['contour','Contour'],['emboss','Emboss'],['imprint','Imprint']] as const;
export type ACTextEffect=typeof AC_TEXT_EFFECTS[number][0];
export const AC_EDGE_THICKNESS={...PIXEL_CONTOUR_TUNING.width,label:'Contour width px',min:.1} as const;
export const AC_CONTRAST_THICKNESS={...AC_EDGE_THICKNESS,max:2*AC_EDGE_THICKNESS.max} as const;
export const acEdgeThickness=(settings?:{edgeThickness?:number})=>settings?.edgeThickness??AC_EDGE_THICKNESS.initial;
// Legacy presets used a shared width. Capture that width when either control is edited.
export const acContrastThickness=(settings?:{edgeThickness?:number;edgeContrastThickness?:number})=>settings?.edgeContrastThickness??acEdgeThickness(settings);
export const acTextThicknessDelta=(settings:UiEmissionSettings,width:number):Partial<UiEmissionSettings>=>({edgeThickness:width,edgeContrastThickness:acContrastThickness(settings)});
export const acTextEffectIndex=(effect?:ACTextEffect)=>Math.max(0,AC_TEXT_EFFECTS.findIndex(([id])=>id===effect));

/** Independent AC illumination settings. */
export const AC_NEAR_TEXT_RADIUS={min:0,max:12,initial:2,step:.25} as const;
export const acNearTextRadius=(settings?:{nearTextRadius?:number})=>settings?.nearTextRadius??AC_NEAR_TEXT_RADIUS.initial;
export type UiEmissionSettings=EdgeGapSettings&{
 glow?:ACGlowSettings;
 textEffect?:ACTextEffect;
 edgeThickness?:number;
 edgeContrastThickness?:number;
 edgeContrast?:ACEdgeContrast;
 edgeContrastStrength?:number;
 enabled:boolean; backgroundMode:'global'|'highlights'|'local'; nearTextRadius?:number; nearTextBrightness?:number; backgroundBrightness:number; backgroundOffset:number;
 visibleColorOnly?:boolean;
 bwThreshold?:number; // legacy V2-relative multiplier
 bwCutoff?:number; // actual normalized brightness and saturation cutoff
 neutralEdgesOnly?:boolean;
 neutralBlackOnly?:boolean;
 neutralNoGlow?:boolean;
 edgeExcludeBW?:boolean;
 fillGain:number; fillOffset:number; emissionFloor:number; brightnessInheritance:number; paleAmount:number; saturation:number;
};
export const DEFAULT_UI_EMISSION:Readonly<UiEmissionSettings>=Object.freeze({
 enabled:false,backgroundMode:'global',backgroundBrightness:.8,backgroundOffset:0,
 fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1,
});
const emissionKeys=persistedKeys<UiEmissionSettings>()(['enabled','backgroundMode','backgroundBrightness','backgroundOffset','fillGain','fillOffset','emissionFloor','brightnessInheritance','paleAmount','saturation','glow','textEffect','edgeThickness','edgeContrastThickness','edgeContrast','edgeContrastStrength','edgeSaturationGap','edgeHueGap','edgeOpacityGap','edgeBrightnessGap','nearTextRadius','nearTextBrightness','visibleColorOnly','bwThreshold','bwCutoff','neutralEdgesOnly','neutralBlackOnly','neutralNoGlow','edgeExcludeBW']);
/** Retire global highlight compression and black lift. Old local settings
 * keep their near-text effect without dimming the entire wallpaper. */
export function resolveUiEmissionBackground(settings:UiEmissionSettings):UiEmissionSettings{
 if(settings.backgroundMode==='global'&&settings.backgroundOffset===0)return settings;
 const local=settings.backgroundMode==='local';
 return {...settings,backgroundMode:'global',backgroundOffset:0,
  backgroundBrightness:local&&settings.nearTextBrightness===undefined?1:settings.backgroundBrightness,
  ...(local?{nearTextBrightness:settings.nearTextBrightness??settings.backgroundBrightness}:{})};
}
export const AC_BW_DEFAULT=.09;
// Interpret previously saved multipliers as their actual saturation cutoff.
export const acBWThreshold=(settings?:UiEmissionSettings)=>settings?.bwCutoff??(settings?.bwThreshold!==undefined?settings.bwThreshold*PALETTE_CHROMA_THRESHOLD:settings?.visibleColorOnly?AC_BW_DEFAULT:0);
export const acNeutralThreshold=(settings?:UiEmissionSettings)=>acBWThreshold(settings)||AC_BW_DEFAULT;
export function acNeutralEdges(settings?:UiEmissionSettings){return !!settings?.neutralEdgesOnly;}
export function acBlackOnly(settings?:UiEmissionSettings){return !!settings?.neutralBlackOnly;}
/** An explicitly edited emitter owns its classification; old saves inherit the legacy values. */
export function acGlowNeutralFilter(settings?:UiEmissionSettings,glow?:ACGlowSettings):ACGlowNeutralFilter{
 return glow?.neutralFilter??{cutoff:acBWThreshold(settings),blackOnly:acBlackOnly(settings),exclude:!!settings?.neutralNoGlow};
}
export type ActiveUiEmission=UiEmissionSettings;
// Common presentation settings, not a dependency on AC illumination math.
export function activeUiEmission(p?:{uiEmission?:UiEmissionSettings;version?:number}):ActiveUiEmission|undefined{
 return p?.uiEmission?.enabled?p.uiEmission:p?.version===2?{...DEFAULT_UI_EMISSION,...p.uiEmission,enabled:true}:undefined;
}
/** Accept retired settings on read, but never reactivate their rendering behavior. */
export function resolveACGlow(glow?:Partial<ACGlowSettings>):ACGlowSettings{
 const {inheritanceMode:_retired,...active}=glow??{};
 return {...DEFAULT_AC_GLOW,...active,cap:false};
}
export function activeACGlow(p?:ActiveUiEmission):ACGlowSettings|undefined{return p?.enabled?resolveACGlow(p.glow):undefined;}
export function validUiEmission(value:unknown):value is UiEmissionSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as UiEmissionSettings;
 const inRange=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).every(key=>emissionKeys.includes(key))&&(p.edgeExcludeBW===undefined||typeof p.edgeExcludeBW==='boolean')&&(p.neutralEdgesOnly===undefined||typeof p.neutralEdgesOnly==='boolean')&&(p.neutralBlackOnly===undefined||typeof p.neutralBlackOnly==='boolean')&&(p.neutralNoGlow===undefined||typeof p.neutralNoGlow==='boolean')&&(p.visibleColorOnly===undefined||typeof p.visibleColorOnly==='boolean')&&(p.bwThreshold===undefined||inRange(p.bwThreshold,0,1))&&(p.bwCutoff===undefined||inRange(p.bwCutoff,0,1))&&(p.glow===undefined||validACGlow(p.glow))&&
  (p.textEffect===undefined||AC_TEXT_EFFECTS.some(([id])=>id===p.textEffect))&&
  (p.edgeThickness===undefined||inRange(p.edgeThickness,AC_EDGE_THICKNESS.min,AC_EDGE_THICKNESS.max))&&
  (p.edgeContrastThickness===undefined||inRange(p.edgeContrastThickness,AC_CONTRAST_THICKNESS.min,AC_CONTRAST_THICKNESS.max))&&
  (p.edgeContrast===undefined||validEdgeContrast(p.edgeContrast))&&
  (p.edgeContrastStrength===undefined||inRange(p.edgeContrastStrength,0,1))&&
  (p.edgeSaturationGap===undefined||inRange(p.edgeSaturationGap,-1,1))&&
  (p.edgeHueGap===undefined||inRange(p.edgeHueGap,-.5,.5))&&
  (p.edgeOpacityGap===undefined||inRange(p.edgeOpacityGap,-1,1))&&
  (p.edgeBrightnessGap===undefined||inRange(p.edgeBrightnessGap,-1,1))&&
  typeof p.enabled==='boolean'&&(p.backgroundMode==='global'||p.backgroundMode==='highlights'||p.backgroundMode==='local')&&
  (p.nearTextRadius===undefined||inRange(p.nearTextRadius,AC_NEAR_TEXT_RADIUS.min,AC_NEAR_TEXT_RADIUS.max))&&
  (p.nearTextBrightness===undefined||inRange(p.nearTextBrightness,0,1))&&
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
export function acHueRGB(rgb:readonly number[],strength=1){
 if(!strength)return rgb.slice();
 const hi=Math.max(...rgb),lo=Math.min(...rgb);
 if(hi<=lo)return rgb.slice();
 if(strength===1)return rgb.map(v=>(v-lo)*hi/(hi-lo));
 return rgb.map(v=>v+((v-lo)*hi/(hi-lo)-v)*strength);
}
// Rotate display-space HSV hue on its circle, retaining both extrema.
export function acRotateHueRGB(rgb:readonly number[],shift:number){
 if(!shift)return rgb.slice();
 const [r,g,b]=rgb,hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
 if(d<=0)return rgb.slice();
 const h=hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4;
 const t=(h+6+shift*6)%6;
 return [0,4,2].map(offset=>lo+d*Math.max(0,Math.min(1,Math.abs((t+offset)%6-3)-1)));
}
export const acHueSourceGLSL=`
 vec3 acHueSource(vec3 rgb,bool hueOnly){
  if(!hueOnly)return rgb;
  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b));
  return hi>lo?(rgb-vec3(lo))*(hi/(hi-lo)):rgb;
 }
 // Keep the original raw-hue function available to independent edge contrast.
 vec3 acHueSource(vec3 rgb,bool hueOnly,float hueShift){
  if(hueShift==0.0)return acHueSource(rgb,hueOnly);
  rgb=acHueSource(rgb,hueOnly);
  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b)),d=hi-lo;
  if(d<=0.0)return rgb;
  float h=hi==rgb.r?(rgb.g-rgb.b)/d:hi==rgb.g?(rgb.b-rgb.r)/d+2.0:(rgb.r-rgb.g)/d+4.0;
  vec3 unit=clamp(abs(mod(vec3(h+6.0*hueShift)+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
  return vec3(lo)+d*unit;
 }
 vec3 acHueSource(vec3 rgb,float strength,float hueShift){
  if(strength==0.0)return acHueSource(rgb,false,hueShift);
  if(strength==1.0)return acHueSource(rgb,true,hueShift);
  return acHueSource(mix(rgb,acHueSource(rgb,true),strength),false,hueShift);
 }
`;
/** Actual normalized peak and relative chroma thresholds, independent of V2.
 * Input is original display RGB before saturation, lift or gain. */
export function uiVisibleChromatic(rgb:readonly number[],threshold:number){
 const peak=Math.max(...rgb),low=Math.min(...rgb);
 return threshold<1&&peak>=threshold&&peak-low>=peak*threshold;
}
export function uiVisibleColorSource(rgb:readonly number[],enabled:boolean,threshold=AC_BW_DEFAULT,blackOnly=false){
 if(!enabled||threshold<=0)return rgb.slice();
 const peak=Math.max(...rgb);
 if(blackOnly?peak>=threshold:uiVisibleChromatic(rgb,threshold))return rgb.slice();
 return [peak,peak,peak];
}
export const uiVisibleChromaticGLSL=`
 bool uiVisibleChromatic(vec3 rgb,float threshold){
  float hi=max(rgb.r,max(rgb.g,rgb.b)),lo=min(rgb.r,min(rgb.g,rgb.b));
  return threshold<1.0&&hi>=threshold&&hi-lo>=hi*threshold;
 }
 // Black uses the same peak cutoff as the existing B/W classifier.
 bool uiNeutralEffect(vec3 rgb,float threshold,bool blackOnly){
  return blackOnly?max(rgb.r,max(rgb.g,rgb.b))<threshold:!uiVisibleChromatic(rgb,threshold);
 }
`;
export const uiEmissionMathGLSL=`
 ${uiVisibleChromaticGLSL}
 float uiPeak(vec3 rgb){return max(rgb.r,max(rgb.g,rgb.b));}
 vec3 uiVisibleColorSource(vec3 rgb,float threshold,bool blackOnly){
  if(threshold<=0.0)return rgb;
  return uiNeutralEffect(rgb,threshold,blackOnly)?vec3(uiPeak(rgb)):rgb;
 }
 vec3 uiVisibleColorSource(vec3 rgb,float threshold){return uiVisibleColorSource(rgb,threshold,false);}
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
