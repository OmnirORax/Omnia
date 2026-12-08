import {TEXT_GLOW_SPREAD,textGlowLayers} from './textGlow.ts';

export type UiEmissionV4Settings={
 enabled:boolean; backgroundMode:'global'|'highlights'; backgroundBrightness:number;
 outputMode:'limit'|'compress'; intensity:number; spread:number; saturation:number;
};
export const V4_INTENSITY_MAX=2;
// One existing linear RGB attachment stores radiance divided by this known bound.
// The slider can exceed SDR white; no per-channel clipping occurs before propagation.
export const V4_RADIANCE_SCALE=1+V4_INTENSITY_MAX;
export const DEFAULT_UI_EMISSION_V4:Readonly<UiEmissionV4Settings>=Object.freeze({
 enabled:false,backgroundMode:'highlights',backgroundBrightness:.65,outputMode:'limit',
 intensity:.5,spread:TEXT_GLOW_SPREAD.initial,saturation:1,
});
export const activeUiEmissionV4=(p?:{uiEmissionV4?:UiEmissionV4Settings})=>p?.uiEmissionV4?.enabled?p.uiEmissionV4:undefined;
export function validUiEmissionV4(value:unknown):value is UiEmissionV4Settings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as UiEmissionV4Settings;
 const range=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).length===Object.keys(DEFAULT_UI_EMISSION_V4).length&&Object.keys(value).every(key=>key in DEFAULT_UI_EMISSION_V4)&&
  typeof p.enabled==='boolean'&&(p.backgroundMode==='global'||p.backgroundMode==='highlights')&&
  (p.outputMode==='limit'||p.outputMode==='compress')&&range(p.backgroundBrightness,0,1)&&range(p.intensity,0,V4_INTENSITY_MAX)&&
  range(p.spread,TEXT_GLOW_SPREAD.min,TEXT_GLOW_SPREAD.max)&&range(p.saturation,0,2);
}
// Experimental shoulder: identity through half the available range, then C1
// continuous rational rolloff toward 1. No channel-specific clipping.
export function v4OutputPeak(peak:number,compress:boolean){
 return compress?(peak<=.5?peak:1-.25/peak):Math.min(1,peak);
}
export function v4Source(rgb:readonly number[],intensity:number){
 const peak=Math.max(...rgb),power=peak+intensity;
 return peak>0?rgb.map(c=>c/peak*power):rgb.map(()=>power);
}
export function v4Output(rgb:readonly number[],compress:boolean){
 const peak=Math.max(...rgb);
 return peak>0?rgb.map(c=>c/peak*v4OutputPeak(peak,compress)):rgb.slice();
}
export function v4AddLight(base:readonly number[],light:readonly number[],compress:boolean){
 if(light.some((c,i)=>c>0&&base[i]>=1))return base.slice();
 const ratio=Math.max(...light.map((c,i)=>c>0?c/(1-base[i]):0));
 const scale=ratio>0?v4OutputPeak(ratio,compress)/ratio:1;
 return base.map((c,i)=>c+light[i]*scale);
}
/** The same normalized, three-scale propagation profile is used for all glyph consumers. */
export function v4GlowWeights(intensity:number,spread:number):[number,number,number]{
 const layers=textGlowLayers(1,spread);
 const total=layers.reduce((sum,layer)=>sum+layer.opacity,0);
 const gate=Math.min(1,intensity);
 return total>0?[layers[0].opacity/total*gate,layers[1].opacity/total*gate,layers[2].opacity/total*gate]:[0,0,0];
}
export const uiEmissionV4MathGLSL=`
 float v4OutputPeak(float peak,bool compress){
  return compress?(peak<=.5?peak:1.0-.25/peak):min(1.0,peak);
 }
 vec3 v4Source(vec3 rgb,float intensity){
  return uiSetPeak(rgb,uiPeak(rgb)+intensity);
 }
 vec3 v4Output(vec3 rgb,bool compress){
  return uiSetPeak(rgb,v4OutputPeak(uiPeak(rgb),compress));
 }
 vec3 v4AddLight(vec3 base,vec3 light,bool compress){
  vec3 room=1.0-base;
  if(any(bvec3(room.r<=0.0&&light.r>0.0,room.g<=0.0&&light.g>0.0,room.b<=0.0&&light.b>0.0)))return base;
  vec3 ratios=vec3(room.r>0.0?light.r/room.r:0.0,room.g>0.0?light.g/room.g:0.0,room.b>0.0?light.b/room.b:0.0);
  float ratio=uiPeak(ratios);
  return ratio>0.0?base+light*(v4OutputPeak(ratio,compress)/ratio):base;
 }
`;
