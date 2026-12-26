import {persistedKeys} from '../core/persistedKeys.ts';
import {toLinear,toDisplay} from '../scene/bloomLabMath.mjs';
import {DEFAULT_UI_EMISSION,acBWThreshold,acBlackOnly,uiVisibleColorSource,validACColorLimit,type ACGlowColorLimit,type UiEmissionSettings} from './uiEmission.ts';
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
export type ACInkMaterial=ACSourceTuning&{color?:string|null;backgroundAutoColor?:boolean;backgroundAutoExcludeNeutral?:boolean;backgroundRawHue?:boolean;backgroundHueCouple?:boolean;paleAmount:number;edgeSaturationGap:number;edgeHueGap:number;edgeExcludeBW:boolean;edgeSaturationGapConditional?:boolean;adaptiveContrastRestore?:boolean;adaptiveContrastThreshold?:number;textColorLimit?:ACGlowColorLimit};
export function acInkMaterial(settings:UiEmissionSettings&Pick<ACInkMaterial,'adaptiveContrastThreshold'>=DEFAULT_UI_EMISSION):ACInkMaterial{
 const [edgeSaturationGap,edgeHueGap]=coreColorGaps(settings);
 return {...acSourceTuning(settings),color:null,paleAmount:settings.paleAmount,edgeSaturationGap,edgeHueGap,edgeExcludeBW:!!settings.edgeExcludeBW,edgeSaturationGapConditional:false,adaptiveContrastRestore:false,adaptiveContrastThreshold:settings.adaptiveContrastThreshold??.5};
}
/** One domain per numeric DOF, for both absolute values and relative offsets. */
export const AC_INK_NUMERIC_RANGES={
 fillGain:[0,2],fillOffset:[0,1],saturation:[0,2],bwCutoff:[0,1],paleAmount:[0,.99],edgeSaturationGap:[-1,1],edgeHueGap:[-.5,.5],adaptiveContrastThreshold:[0,1],
} as const satisfies Record<Exclude<keyof ACInkMaterial,'neutralBlackOnly'|'edgeExcludeBW'|'edgeSaturationGapConditional'|'adaptiveContrastRestore'|'color'|'backgroundAutoColor'|'backgroundAutoExcludeNeutral'|'backgroundRawHue'|'backgroundHueCouple'|'textColorLimit'>,readonly [number,number]>;
const numericKeys=Object.keys(AC_INK_NUMERIC_RANGES) as (keyof typeof AC_INK_NUMERIC_RANGES)[];
const booleanKeys=['neutralBlackOnly','edgeExcludeBW'] as const;
const optionalBooleanKeys=['edgeSaturationGapConditional','adaptiveContrastRestore','backgroundAutoColor','backgroundAutoExcludeNeutral','backgroundRawHue','backgroundHueCouple'] as const;
const materialKeys=new Set(persistedKeys<ACInkMaterial>()([...numericKeys,...booleanKeys,...optionalBooleanKeys,'color','textColorLimit']));
export function validACInkMaterial(value:unknown):value is ACInkMaterial{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as ACInkMaterial,keys=Object.keys(value),allowed=materialKeys;
 return keys.length>=numericKeys.length+booleanKeys.length-1&&keys.length<=numericKeys.length+booleanKeys.length+optionalBooleanKeys.length+2&&(p.textColorLimit===undefined||validACColorLimit(p.textColorLimit))&&keys.every(key=>allowed.has(key))&&numericKeys.every(key=>{
  const [min,max]=AC_INK_NUMERIC_RANGES[key],n=p[key];return key==='adaptiveContrastThreshold'&&n===undefined||typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
 })&&booleanKeys.every(key=>typeof p[key]==='boolean')&&optionalBooleanKeys.every(key=>p[key]===undefined||typeof p[key]==='boolean')&&(p.color===undefined||p.color===null||typeof p.color==='string'&&/^#[0-9a-f]{6}$/i.test(p.color));
}
export type ACInkDelta=Partial<ACInkMaterial>;
export function validACInkDelta(value:unknown):value is ACInkDelta{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([key,v])=>{
  if(booleanKeys.some(k=>k===key)||optionalBooleanKeys.some(k=>k===key))return typeof v==='boolean';
  if(key==='textColorLimit')return validACColorLimit(v);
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
  result[key]=Math.max(min,Math.min(max,(base[key]??.5)+(delta[key]??0)));
 }
 for(const key of [...booleanKeys,...optionalBooleanKeys])if(delta[key]!==undefined)result[key]=delta[key];
 if(delta.color!==undefined)result.color=delta.color;
 if(delta.textColorLimit!==undefined)result.textColorLimit={...delta.textColorLimit};
 return result;
}
/** An absolute-value control writes only the difference for the edited DOF. */
export function editACInkDelta(base:ACInkMaterial,previous:ACInkDelta,edit:Partial<ACInkMaterial>,retainDefaults=false):ACInkDelta{
 const next={...previous};
 for(const key of numericKeys){
  const value=edit[key];if(value===undefined)continue;
  const [min,max]=AC_INK_NUMERIC_RANGES[key];if(!Number.isFinite(value)||value<min||value>max)continue;
  const difference=value-(base[key]??.5);if(difference===0&&!retainDefaults)delete next[key];else next[key]=difference;
 }
 for(const key of [...booleanKeys,...optionalBooleanKeys]){
  const value=edit[key];if(value===undefined)continue;
  const baseline=(key==='backgroundAutoColor'||key==='backgroundAutoExcludeNeutral'||key==='backgroundRawHue'||key==='backgroundHueCouple')?base[key]??false:base[key];
  if(value===baseline&&!retainDefaults)delete next[key];else next[key]=value;
 }
 if(validACColorLimit(edit.textColorLimit))next.textColorLimit={...edit.textColorLimit};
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
// Automatic correction protects a modest contrast floor, not the entire pre-glow separation.
export const AC_AUTOMATIC_CONTRAST_GAP=.2;
/** Minimum signed ordinary S/V offset that separates visible ink from accumulated glow.
 * Restore only enough of the ink's own pre-glow separation to reach the automatic target.
 * RGB distance avoids treating different hues or brightness/saturation cancellations as identical.
 * Blend the two-segment saturation path toward direct brightness contrast as visible chroma falls. */
export function acConditionalSaturationDelta(hsv:readonly number[],glow:readonly number[],reference:readonly number[]|undefined,direction:number,preserveBW=false){
 const [h,s,v]=hsv;
 if(!reference&&!direction)return 0;
 const rgb=(d:number)=>{
  const [sat,value]=preserveBW?[0,Math.max(0,Math.min(1,v-d))]:offsetEdgeSV(s,v,d);
  const ordinary=[0,4,2].map(n=>value*(1-sat+sat*Math.max(0,Math.min(1,Math.abs(((6*h+n)%6+6)%6-3)-1))));
  if(preserveBW||d===0)return ordinary;
  const start=[0,4,2].map(n=>v*(1-s+s*Math.max(0,Math.min(1,Math.abs(((6*h+n)%6+6)%6-3)-1))));
  const room=d>0?1-s+v:s+1-v;
  const progress=room>0?Math.min(1,Math.abs(d)/room):0;
  const x=Math.min(1,s*v/.25),weight=x*x*(3-2*x);
  return ordinary.map((c,i)=>weight*c+(1-weight)*(start[i]+((d>0?0:1)-start[i])*progress));
 };
 const distance=(a:number[])=>Math.max(...a.map((c,i)=>Math.abs(c-glow[i])));
 const start=rgb(0);
 const threshold=reference?Math.min(AC_AUTOMATIC_CONTRAST_GAP,Math.max(...start.map((c,i)=>Math.abs(c-reference[i])))):Math.abs(direction);
 if(distance(start)>=threshold)return 0;
 const gap=reference?threshold:Math.min(1,threshold+1/65535);
 const exit=(a:number[],b:number[])=>Math.min(...a.map((c,i)=>{
  const d=b[i]-c;
  return Math.abs(d)<1e-7?2:((d>0?gap:-gap)+glow[i]-c)/d;
 }));
 const candidate=(sign:number)=>{
  const satRoom=preserveBW?0:sign>0?1-s:s;
  const valueRoom=sign>0?v:1-v;
  const mid=rgb(sign*satRoom),end=rgb(sign*(satRoom+valueRoom));
  const first=exit(start,mid);
  if(first<=1)return sign*satRoom*Math.max(0,first);
  const second=exit(mid,end);
  if(second<=1)return sign*(satRoom+valueRoom*Math.max(0,second));
  return null;
 };
 if(reference){
  const positive=candidate(1),negative=candidate(-1);
  if(positive!==null&&(negative===null||Math.abs(positive)<Math.abs(negative)||Math.abs(positive)===Math.abs(negative)&&v>=.5))return positive;
  if(negative!==null)return negative;
  return 0;
 }else{
  const sign=direction>0?1:-1;
  const preferred=candidate(sign);if(preferred!==null)return preferred;
  const opposite=candidate(-sign);if(opposite!==null)return opposite;
 }
 // An impossible range gets the largest attainable separation.
 return Math.max(...glow)>=1-Math.min(...glow)?(preserveBW?0:1-s)+v:-((preserveBW?0:s)+1-v);
}
export const acConditionalSaturationGLSL=`
 vec3 acGlowOffsetRGB(vec3 hsv,float delta,bool preserveBW){
  vec3 start=edgeRGB(hsv);
  vec3 adjusted=hsv;
  adjusted.yz=preserveBW?vec2(0.0,clamp(hsv.z-delta,0.0,1.0)):offsetEdgeSV(hsv.yz,delta);
  vec3 ordinary=edgeRGB(adjusted);
  if(preserveBW||delta==0.0)return ordinary;
  float room=delta>0.0?1.0-hsv.y+hsv.z:hsv.y+1.0-hsv.z;
  float progress=room>0.0?min(1.0,abs(delta)/room):0.0;
  float chromaWeight=smoothstep(0.0,.25,hsv.y*hsv.z);
  return mix(mix(start,vec3(delta>0.0?0.0:1.0),progress),ordinary,chromaWeight);
 }
 float acGlowExit(vec3 a,vec3 b,vec3 glow,float gap){
  vec3 d=b-a; bvec3 moving=greaterThan(abs(d),vec3(1e-7));
  vec3 bound=mix(vec3(-gap),vec3(gap),greaterThan(d,vec3(0.0)));
  vec3 t=mix(vec3(2.0),(bound+glow-a)/mix(vec3(1.0),d,moving),moving);
  return min(t.x,min(t.y,t.z));
 }
 float acGlowCandidate(vec3 hsv,vec3 start,vec3 glow,float gap,float sign,bool preserveBW){
  float satRoom=preserveBW?0.0:sign>0.0?1.0-hsv.y:hsv.y;
  float valueRoom=sign>0.0?hsv.z:1.0-hsv.z;
  vec3 mid=acGlowOffsetRGB(hsv,sign*satRoom,preserveBW);
  float t=acGlowExit(start,mid,glow,gap);
  if(t<=1.0)return sign*satRoom*max(0.0,t);
  t=acGlowExit(mid,acGlowOffsetRGB(hsv,sign*(satRoom+valueRoom),preserveBW),glow,gap);
  if(t<=1.0)return sign*(satRoom+valueRoom*max(0.0,t));
  return 3.0;
 }
 float acConditionalSaturationDelta(vec3 hsv,vec3 glow,float threshold,float preferredDirection,bool preserveBW,bool automatic){
  if(!automatic&&preferredDirection==0.0)return 0.0;
  vec3 start=acGlowOffsetRGB(hsv,0.0,preserveBW);
  if(uiPeak(abs(start-glow))>=threshold)return 0.0;
  float gap=automatic?threshold:min(1.0,threshold+1.0/65535.0);
  if(automatic){
   float positive=acGlowCandidate(hsv,start,glow,gap,1.0,preserveBW);
   float negative=acGlowCandidate(hsv,start,glow,gap,-1.0,preserveBW);
   if(positive!=3.0&&(negative==3.0||abs(positive)<abs(negative)||abs(positive)==abs(negative)&&hsv.z>=.5))return positive;
   if(negative!=3.0)return negative;
   return 0.0;
  }else{
   float direction=preferredDirection>0.0?1.0:-1.0;
   float delta=acGlowCandidate(hsv,start,glow,gap,direction,preserveBW);
   if(delta!=3.0)return delta;
   delta=acGlowCandidate(hsv,start,glow,gap,-direction,preserveBW);
   if(delta!=3.0)return delta;
  }
  return uiPeak(glow)>=1.0-min(glow.r,min(glow.g,glow.b))?(preserveBW?0.0:1.0-hsv.y)+hsv.z:-((preserveBW?0.0:hsv.y)+1.0-hsv.z);
 }
`;
/** CPU fallback for native ink; matches the compositor's material-local offsets. */
export function acAdjustInkRGB(ink:readonly number[],fallback:readonly number[],raw:readonly number[],material:ACInkMaterial):number[]{
 const ds=material.adaptiveContrastRestore?0:material.edgeSaturationGap,dh=material.edgeHueGap;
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
 return acAdjustInkRGB(source,source,raw,{...material,paleAmount:0,edgeSaturationGap:material.edgeSaturationGapConditional||material.adaptiveContrastRestore?0:material.edgeSaturationGap,edgeHueGap:0,color:null});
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
  ink:[ink?.paleAmount??0,ink?.adaptiveContrastRestore?0:ink?.edgeSaturationGap??0,ink?.edgeHueGap??0,+material.neutralBlackOnly+2*+(!!ink?.edgeExcludeBW)] as const,
  color:ink?.color?hexRGB(ink.color):[0,0,0] as [number,number,number],hasColor:!!ink?.color};
}
