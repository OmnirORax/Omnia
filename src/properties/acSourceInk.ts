import {toLinear,toDisplay} from '../scene/bloomLabMath.mjs';
import {DEFAULT_UI_EMISSION,acBWThreshold,acBlackOnly,uiVisibleColorSource,type UiEmissionSettings} from './uiEmission.ts';
import {coreColorGaps} from './uiEdgeContrast.ts';

/** Color response is a material operation, not part of wallpaper/motif identity.
 * Legacy emission settings are resolved at the boundary, before evaluation. */
export type ACSourceTuning={
 fillGain:number;fillOffset:number;saturation:number;bwCutoff:number;neutralBlackOnly:boolean;
};
export function acSourceTuning(settings:UiEmissionSettings=DEFAULT_UI_EMISSION):ACSourceTuning{
 return {fillGain:settings.fillGain,fillOffset:settings.fillOffset,saturation:settings.saturation,
  bwCutoff:acBWThreshold(settings),neutralBlackOnly:acBlackOnly(settings)};
}
/** Full ink response snapshot. It inherits the old global settings until the first material edit. */
export type ACInkMaterial=ACSourceTuning&{paleAmount:number;edgeSaturationGap:number;edgeHueGap:number;edgeExcludeBW:boolean};
export function acInkMaterial(settings:UiEmissionSettings=DEFAULT_UI_EMISSION):ACInkMaterial{
 const [edgeSaturationGap,edgeHueGap]=coreColorGaps(settings);
 return {...acSourceTuning(settings),paleAmount:settings.paleAmount,edgeSaturationGap,edgeHueGap,edgeExcludeBW:!!settings.edgeExcludeBW};
}
export function validACInkMaterial(value:unknown):value is ACInkMaterial{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as ACInkMaterial;
 const range=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).length===9&&range(p.fillGain,0,2)&&range(p.fillOffset,0,1)&&range(p.saturation,0,2)&&range(p.bwCutoff,0,1)&&typeof p.neutralBlackOnly==='boolean'&&range(p.paleAmount,0,.99)&&range(p.edgeSaturationGap,-1,1)&&range(p.edgeHueGap,-.5,.5)&&typeof p.edgeExcludeBW==='boolean';
}
export function acSourceInkRGB(source:readonly number[],tuning:ACSourceTuning):number[]{
 const rgb=uiVisibleColorSource(source,true,tuning.bwCutoff,tuning.neutralBlackOnly);
 const hi=Math.max(...rgb),lo=Math.min(...rgb),amount=tuning.saturation;
 const adjusted=rgb.map(v=>amount<=1?hi+(v-hi)*amount:hi>lo?v+((v-lo)*hi/(hi-lo)-v)*(amount-1):v);
 const linear=adjusted.map(toLinear),peak=Math.max(...linear);
 const target=Math.max(0,Math.min(1,peak*tuning.fillGain+tuning.fillOffset));
 return (peak>0?linear.map(v=>v*target/peak):[target,target,target]).map(toDisplay);
}
/** Requires uiEmissionMathGLSL and SCENE_COLOR_SPACE_GLSL in the caller.
 * vec4 = gain, black lift, saturation, B/W cutoff; keep the operation identical
 * whether evaluated on a cached field or at a material's covered pixel. */
export const acSourceInkGLSL=`
 vec3 acSourceInk(vec3 source,vec4 tuning,bool blackOnly){
  vec3 rgb=uiVisibleColorSource(source,tuning.w,blackOnly);
  float hi=uiPeak(rgb),lo=min(rgb.r,min(rgb.g,rgb.b));
  if(tuning.z<=1.0)rgb=mix(vec3(hi),rgb,tuning.z);
  else if(hi>lo)rgb=mix(rgb,(rgb-vec3(lo))*(hi/(hi-lo)),tuning.z-1.0);
  if(tuning.x==1.0&&tuning.y==0.0)return rgb;
  vec3 ink=linearColour(rgb);
  return displayColour(uiSetPeak(ink,clamp(uiPeak(ink)*tuning.x+tuning.y,0.0,1.0)));
 }
`;
