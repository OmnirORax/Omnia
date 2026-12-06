import {activeUiEmissionV4,type UiEmissionV4Settings} from './uiEmissionV4.ts';
export type V3Propagation='separate'|'joint';
export type V3GlowSettings={propagation:V3Propagation;stops:number;gain?:number;uniform:number;spread:number;distribution:number;highlight:number;cap:boolean;sharp:boolean;coreLock:boolean};
export const V3_GLOW_MAX_SPREAD=180;
// Read saves made during the dynamic-range experiment without retaining
// its gain mapping in the renderer. The original lab stop range is restored.
export const V3_MIN_STOPS=-4,V3_MAX_STOPS=18;
export const MAX_V3_GAIN=2**100;
export function restoredV3Stops(s:V3GlowSettings){
 return s.gain===undefined?s.stops:Math.max(V3_MIN_STOPS,Math.min(V3_MAX_STOPS,Math.log2(s.gain)));
}
export function normalizedV3Glow(s?:V3GlowSettings):V3GlowSettings{
 const {gain,...settings}={...DEFAULT_V3_GLOW,...s};
 return {...settings,stops:restoredV3Stops({...settings,gain})};
}
export const DEFAULT_V3_GLOW:Readonly<V3GlowSettings>=Object.freeze({propagation:'joint',stops:0,uniform:0,spread:20,distribution:-1,highlight:0,cap:false,sharp:true,coreLock:true});
export function validV3Glow(value:unknown):value is V3GlowSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as V3GlowSettings;
 const range=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).every(k=>k in DEFAULT_V3_GLOW||k==='gain')&&(p.gain===undefined||range(p.gain,0,MAX_V3_GAIN))&&
  (p.propagation==='separate'||p.propagation==='joint')&&range(p.stops,-4,18)&&range(p.uniform,0,8)&&range(p.spread,0,V3_GLOW_MAX_SPREAD)&&range(p.distribution,-1,1)&&range(p.highlight,0,1)&&typeof p.cap==='boolean'&&typeof p.sharp==='boolean'&&typeof p.coreLock==='boolean';
}

/** Independent V3 illumination settings. */
export type UiEmissionSettings={
 glow?:V3GlowSettings;
 enabled:boolean; backgroundMode:'global'|'highlights'; backgroundBrightness:number; backgroundOffset:number;
 fillGain:number; fillOffset:number; emissionFloor:number; brightnessInheritance:number; paleAmount:number; saturation:number;
};
export const DEFAULT_UI_EMISSION:Readonly<UiEmissionSettings>=Object.freeze({
 enabled:false,backgroundMode:'global',backgroundBrightness:.8,backgroundOffset:0,
 fillGain:1,fillOffset:0,emissionFloor:0,brightnessInheritance:0,paleAmount:0,saturation:1,
});
export type ActiveUiEmission=UiEmissionSettings&{v4?:UiEmissionV4Settings};
// Common presentation settings, not a dependency on V3 illumination math.
export function activeUiEmission(p?:{uiEmission?:UiEmissionSettings;uiEmissionV4?:UiEmissionV4Settings}):ActiveUiEmission|undefined{
 const v4=activeUiEmissionV4(p);
 return v4?{...DEFAULT_UI_EMISSION,enabled:true,backgroundMode:v4.backgroundMode,backgroundBrightness:v4.backgroundBrightness,saturation:v4.saturation,v4}:p?.uiEmission?.enabled?{...p.uiEmission,fillGain:1,fillOffset:0,backgroundOffset:0}:undefined;
}
/** Old saved V3 settings retain their fields and acquire the new glow defaults. */
export function activeV3Glow(p?:ActiveUiEmission):V3GlowSettings|undefined{return p?.enabled&&!p.v4?normalizedV3Glow(p.glow):undefined;}
export function validUiEmission(value:unknown):value is UiEmissionSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as UiEmissionSettings;
 const inRange=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).every(key=>key in DEFAULT_UI_EMISSION||key==='glow')&&(p.glow===undefined||validV3Glow(p.glow))&&
  typeof p.enabled==='boolean'&&(p.backgroundMode==='global'||p.backgroundMode==='highlights')&&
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
export const uiEmissionMathGLSL=`
 float uiPeak(vec3 rgb){return max(rgb.r,max(rgb.g,rgb.b));}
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
