import {toLinear,toDisplay} from '../scene/bloomLabMath.mjs';
import {DEFAULT_UI_EMISSION,acBWThreshold,acBlackOnly,uiVisibleColorSource,type UiEmissionSettings} from './uiEmission.ts';
import {coreColorGaps,offsetEdgeSV} from './uiEdgeContrast.ts';
import {colorHue} from '../scene/palette.ts';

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
export type ACInkMaterial=ACSourceTuning&{color?:string|null;paleAmount:number;edgeSaturationGap:number;edgeHueGap:number;edgeExcludeBW:boolean;edgeSaturationGapConditional?:boolean};
export function acInkMaterial(settings:UiEmissionSettings=DEFAULT_UI_EMISSION):ACInkMaterial{
 const [edgeSaturationGap,edgeHueGap]=coreColorGaps(settings);
 return {...acSourceTuning(settings),color:null,paleAmount:settings.paleAmount,edgeSaturationGap,edgeHueGap,edgeExcludeBW:!!settings.edgeExcludeBW,edgeSaturationGapConditional:false};
}
/** One domain per numeric DOF, for both absolute values and relative offsets. */
export const AC_INK_NUMERIC_RANGES={
 fillGain:[0,2],fillOffset:[0,1],saturation:[0,2],bwCutoff:[0,1],paleAmount:[0,.99],edgeSaturationGap:[-1,1],edgeHueGap:[-.5,.5],
} as const satisfies Record<Exclude<keyof ACInkMaterial,'neutralBlackOnly'|'edgeExcludeBW'|'edgeSaturationGapConditional'|'color'>,readonly [number,number]>;
const numericKeys=Object.keys(AC_INK_NUMERIC_RANGES) as (keyof typeof AC_INK_NUMERIC_RANGES)[];
const booleanKeys=['neutralBlackOnly','edgeExcludeBW'] as const;
const optionalBooleanKeys=['edgeSaturationGapConditional'] as const;
export function validACInkMaterial(value:unknown):value is ACInkMaterial{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as ACInkMaterial,keys=Object.keys(value),allowed=new Set<string>([...numericKeys,...booleanKeys,...optionalBooleanKeys,'color']);
 return keys.length>=numericKeys.length+booleanKeys.length&&keys.length<=numericKeys.length+booleanKeys.length+optionalBooleanKeys.length+1&&keys.every(key=>allowed.has(key))&&numericKeys.every(key=>{
  const [min,max]=AC_INK_NUMERIC_RANGES[key],n=p[key];return Number.isFinite(n)&&n>=min&&n<=max;
 })&&booleanKeys.every(key=>typeof p[key]==='boolean')&&optionalBooleanKeys.every(key=>p[key]===undefined||typeof p[key]==='boolean')&&(p.color===undefined||p.color===null||typeof p.color==='string'&&/^#[0-9a-f]{6}$/i.test(p.color));
}
export type ACInkDelta=Partial<ACInkMaterial>;
export function validACInkDelta(value:unknown):value is ACInkDelta{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([key,v])=>{
  if(booleanKeys.some(k=>k===key)||optionalBooleanKeys.some(k=>k===key))return typeof v==='boolean';
  if(key==='color')return v===null||typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
  if(!numericKeys.some(k=>k===key)||typeof v!=='number'||!Number.isFinite(v))return false;
  const [min,max]=AC_INK_NUMERIC_RANGES[key as keyof typeof AC_INK_NUMERIC_RANGES];
  return Math.abs(v)<=max-min;
 });
}
/** Resolve parameters, not successive pixel transforms. Clamp only the
 * resolved value; stored offsets survive clipping and upstream edits. */
export function resolveACInkDelta(base:ACInkMaterial,delta:ACInkDelta={}):ACInkMaterial{
 const result={...base};
 for(const key of numericKeys){
  const [min,max]=AC_INK_NUMERIC_RANGES[key];
  result[key]=Math.max(min,Math.min(max,base[key]+(delta[key]??0)));
 }
 for(const key of [...booleanKeys,...optionalBooleanKeys])if(delta[key]!==undefined)result[key]=delta[key];
 if(delta.color!==undefined)result.color=delta.color;
 return result;
}
/** An absolute-value control writes only the difference for the edited DOF. */
export function editACInkDelta(base:ACInkMaterial,previous:ACInkDelta,edit:Partial<ACInkMaterial>,retainDefaults=false):ACInkDelta{
 const next={...previous};
 for(const key of numericKeys){
  const value=edit[key];if(value===undefined)continue;
  const [min,max]=AC_INK_NUMERIC_RANGES[key];if(!Number.isFinite(value)||value<min||value>max)continue;
  const difference=value-base[key];if(difference===0&&!retainDefaults)delete next[key];else next[key]=difference;
 }
 for(const key of [...booleanKeys,...optionalBooleanKeys]){
  const value=edit[key];if(value===undefined)continue;
  if(value===base[key]&&!retainDefaults)delete next[key];else next[key]=value;
 }
 if(edit.color!==undefined){if(edit.color===base.color&&!retainDefaults)delete next.color;else next.color=edit.color;}
 return next;
}
export function acSourceInkRGB(source:readonly number[],tuning:ACSourceTuning):number[]{
 const rgb=uiVisibleColorSource(source,true,tuning.bwCutoff,tuning.neutralBlackOnly);
 const hi=Math.max(...rgb),lo=Math.min(...rgb),amount=tuning.saturation;
 const adjusted=rgb.map(v=>amount<=1?hi+(v-hi)*amount:hi>lo?v+((v-lo)*hi/(hi-lo)-v)*(amount-1):v);
 const linear=adjusted.map(toLinear),peak=Math.max(...linear);
 const target=Math.max(0,Math.min(1,peak*tuning.fillGain+tuning.fillOffset));
 return (peak>0?linear.map(v=>v*target/peak):[target,target,target]).map(toDisplay);
}
/** Choose a correction in the same unbounded S/V coordinate advanced by offsetEdgeSV.
 * q = saturation + (1 - value), so saturation overflow transferred into brightness
 * still advances q exactly like the ordinary saturation-offset slider. */
export function acConditionalSaturationDelta(coordinate:number,minDifference:number,maxDifference:number,threshold:number,preferPositive:boolean,enteredRange=true){
 const range=Math.abs(threshold);
 if(!enteredRange||range<=0||!Number.isFinite(coordinate)||!Number.isFinite(minDifference)||!Number.isFinite(maxDifference))return 0;
 const epsilon=1/65535;
 const positiveNeed=Math.max(0,range-minDifference+epsilon),negativeNeed=Math.min(0,-range-maxDifference-epsilon);
 const positiveRoom=Math.max(0,2-coordinate),negativeRoom=Math.max(0,coordinate);
 const positiveFits=positiveNeed<=positiveRoom,negativeFits=-negativeNeed<=negativeRoom;
 if(preferPositive){if(positiveFits)return positiveNeed;if(negativeFits)return negativeNeed;}
 else{if(negativeFits)return negativeNeed;if(positiveFits)return positiveNeed;}
 const positiveApplied=Math.min(positiveNeed,positiveRoom),negativeApplied=-Math.min(-negativeNeed,negativeRoom);
 return preferPositive?negativeApplied:positiveApplied;
}
export const acConditionalSaturationGLSL=`
 float acConditionalSaturationDelta(float coordinate,float minDifference,float maxDifference,float threshold,bool preferPositive,bool enteredRange){
  float range=abs(threshold);
  if(!enteredRange||range<=0.0)return 0.0;
  float epsilon=1.0/65535.0;
  float positiveNeed=max(0.0,range-minDifference+epsilon),negativeNeed=min(0.0,-range-maxDifference-epsilon);
  float positiveRoom=max(0.0,2.0-coordinate),negativeRoom=max(0.0,coordinate);
  bool positiveFits=positiveNeed<=positiveRoom,negativeFits=-negativeNeed<=negativeRoom;
  if(preferPositive){if(positiveFits)return positiveNeed;if(negativeFits)return negativeNeed;}
  else{if(negativeFits)return negativeNeed;if(positiveFits)return positiveNeed;}
  float positiveApplied=min(positiveNeed,positiveRoom),negativeApplied=-min(-negativeNeed,negativeRoom);
  return preferPositive?negativeApplied:positiveApplied;
 }
`;
/** CPU fallback for native ink; matches the compositor's material-local offsets. */
export function acAdjustInkRGB(ink:readonly number[],fallback:readonly number[],raw:readonly number[],material:ACInkMaterial):number[]{
 const ds=material.edgeSaturationGap,dh=material.edgeHueGap;
 if(ds===0&&dh===0)return ink.slice();
 const peak=Math.max(...raw),threshold=material.bwCutoff||.09;
 const neutral=material.neutralBlackOnly?peak<threshold:!(threshold<1&&peak>=threshold&&peak-Math.min(...raw)>=peak*threshold);
 if(neutral&&material.edgeExcludeBW)return ink.slice();
 const hi=Math.max(...ink),lo=Math.min(...ink);
 if(neutral&&material.bwCutoff>0){const v=Math.max(0,Math.min(1,hi-ds));return [v,v,v];}
 const s=hi>0?(hi-lo)/hi:0;
 const hue=colorHue(s===0&&ds!==0?fallback:ink)/360;
 const [sat,value]=offsetEdgeSV(s,hi,ds);
 return [0,4,2].map(n=>{const unit=Math.max(0,Math.min(1,Math.abs(((6*(hue+dh)+n)%6+6)%6-3)-1));return value*(1-sat+sat*unit);});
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

function hexRGB(color:string):[number,number,number]{
 return [1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255) as [number,number,number];
}
/** Solid surfaces have no spatial color variation, so evaluate the material
 * once on the CPU rather than on every covered pixel. */
export function acMaterialDisplayRGB(raw:readonly number[],material:ACInkMaterial,brightness=1){
 const input=material.color?hexRGB(material.color):raw,source=acSourceInkRGB(input,material);
 const shaded=source.map(v=>Math.max(0,Math.min(1,(v+(1-v)*material.paleAmount)*brightness)));
 return acAdjustInkRGB(shaded,source,input,material);
}
/** Apply only carrier saturation and saturation offset to a fixed glow color. */
export function acCoupledGlowRGB(raw:readonly number[],material:ACInkMaterial):number[]{
 const source=acSourceInkRGB(raw,{fillGain:1,fillOffset:0,saturation:material.saturation,bwCutoff:material.bwCutoff,neutralBlackOnly:material.neutralBlackOnly});
 return acAdjustInkRGB(source,source,raw,{...material,paleAmount:0,edgeSaturationGap:material.edgeSaturationGapConditional?0:material.edgeSaturationGap,edgeHueGap:0,color:null});
}
/** Requires acEdgeContrastGLSL, uiEmissionMathGLSL and acSourceInkGLSL. */
export const acMaterialInkGLSL=`
 vec3 acOffsetInk(vec3 ink,vec3 source,vec2 offsets,bool preserveBW){
  if(preserveBW)return vec3(clamp(uiPeak(ink)-offsets.x,0.0,1.0));
  vec3 hsv=edgeHSV(ink);
  if(hsv.y==0.0&&offsets.x!=0.0)hsv.x=edgeHSV(source).x;
  hsv.yz=offsetEdgeSV(hsv.yz,offsets.x);
  hsv.x=fract(hsv.x+offsets.y);
  return edgeRGB(hsv);
 }
 vec3 acMaterialInk(vec3 raw,vec4 tuning,vec4 material,vec3 fixedColor,bool hasFixedColor,float brightness){
  // flags: bit 0 = black only; bit 1 = exclude B/W from modifications.
  int flags=int(material.w);
  bool blackOnly=(flags&1)!=0;
  vec3 sourceRaw=hasFixedColor?fixedColor:raw;
  vec3 source=acSourceInk(sourceRaw,tuning,blackOnly);
  vec3 ink=clamp(mix(source,vec3(1.0),material.x)*brightness,0.0,1.0);
  if(any(notEqual(material.yz,vec2(0.0)))){
   bool neutral=uiNeutralEffect(sourceRaw,tuning.w>0.0?tuning.w:.09,blackOnly);
   if(!((flags&2)!=0&&neutral))ink=acOffsetInk(ink,source,material.yz,neutral&&tuning.w>0.0);
  }
  return ink;
 }
`;
/** Shared uniform layout for material consumers. */
export function acMaterialUniforms(material:ACSourceTuning,ink?:ACInkMaterial){
 return {source:[material.fillGain,material.fillOffset,material.saturation,material.bwCutoff] as const,
  ink:[ink?.paleAmount??0,ink?.edgeSaturationGap??0,ink?.edgeHueGap??0,+material.neutralBlackOnly+2*+(!!ink?.edgeExcludeBW)] as const,
  color:ink?.color?hexRGB(ink.color):[0,0,0] as [number,number,number],hasColor:!!ink?.color};
}
