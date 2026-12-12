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

/** Solid surfaces have no spatial color variation, so evaluate the material
 * once on the CPU rather than on every covered pixel. */
export function acMaterialDisplayRGB(raw:readonly number[],material:ACInkMaterial,brightness=1){
 const source=acSourceInkRGB(raw,material);
 const shaded=source.map(v=>Math.max(0,Math.min(1,(v+(1-v)*material.paleAmount)*brightness)));
 return acAdjustInkRGB(shaded,source,raw,material);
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
 vec3 acMaterialInk(vec3 raw,vec4 tuning,vec4 material,float brightness){
  // flags: bit 0 = black only; bit 1 = exclude B/W from modifications.
  int flags=int(material.w);
  bool blackOnly=(flags&1)!=0;
  vec3 source=acSourceInk(raw,tuning,blackOnly);
  vec3 ink=clamp(mix(source,vec3(1.0),material.x)*brightness,0.0,1.0);
  if(any(notEqual(material.yz,vec2(0.0)))){
   bool neutral=uiNeutralEffect(raw,tuning.w>0.0?tuning.w:.09,blackOnly);
   if(!((flags&2)!=0&&neutral))ink=acOffsetInk(ink,source,material.yz,neutral&&tuning.w>0.0);
  }
  return ink;
 }
`;
/** Shared uniform layout for material consumers. */
export function acMaterialUniforms(material:ACSourceTuning,ink?:ACInkMaterial){
 return {source:[material.fillGain,material.fillOffset,material.saturation,material.bwCutoff] as const,
  ink:[ink?.paleAmount??0,ink?.edgeSaturationGap??0,ink?.edgeHueGap??0,+material.neutralBlackOnly+2*+(!!ink?.edgeExcludeBW)] as const};
}
