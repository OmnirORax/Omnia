import {activeACGlow,acCoreRadiance,acCoreHighlight,type ActiveUiEmission} from '../properties/uiEmission.ts';
import type {ACGlowColorLimit} from '../properties/uiEmission.ts';

/** Match the display-space limit used by the glyph compositor. */
export function limitACEmissionColor(rgb:readonly number[],start:readonly number[],limit:ACGlowColorLimit){
 if(!limit.enabled)return rgb;
 const peak=Math.max(...rgb),startPeak=Math.max(...start);
 if(peak<=0||startPeak<=0)return [0,0,0];
 const saturation=1-Math.min(...rgb)/peak;
 const startSaturation=1-Math.min(...start)/startPeak;
 const value=Math.min(peak,startPeak)*limit.brightness;
 const chromaScale=saturation>0?Math.min(saturation,startSaturation)*limit.saturation/saturation:0;
 return rgb.map(channel=>value*(1-(1-channel/peak)*chromaScale));
}

/** Display-space reference for a texture glow over its existing backdrop.
 * A unit-weight texture target supplies the ceiling for accumulated glow. */
export function limitACTextureColor(base:readonly number[],pattern:readonly number[],start:readonly number[],limit:ACGlowColorLimit){
 if(!limit.enabled)return pattern;
 const delta=pattern.map((channel,i)=>channel-base[i]);
 const initial=start.map((channel,i)=>Math.max(0,channel-base[i]));
 const glow=limitACEmissionColor(delta.map(channel=>Math.max(0,channel)),initial,limit);
 const scale=Math.min(1,...glow.map((channel,i)=>channel>0?(1-base[i])/channel:1));
 return base.map((channel,i)=>Math.max(0,Math.min(1,channel+glow[i]*scale+Math.min(0,delta[i])*limit.brightness)));
}

/** Common core settings; locked cores have no intensity-dependent invalidation. */
export function acCoreSettings(emission?:ActiveUiEmission){
 const g=activeACGlow(emission),locked=g?.coreLock??true,core=g&&!locked?acCoreRadiance(g):{gain:1,uniform:0};
 return {enabled:!!g,locked,cap:g?.cap??false,tuning:[core.gain,core.uniform,g&&!locked?acCoreHighlight(g):0,g?emission?.paleAmount??0:0] as const};
}
/** Reference math for destination-anchored aura: one RGB scale, never channel clipping. */
export function acPatternTarget(original:readonly number[],base:readonly number[],weight:number,gain=1,uniform=0){
 const p=Math.max(...original);
 if(p<=0||weight<=0)return base.slice();
 const peak=Math.min(1,Math.max(...base)+weight*(gain*p+uniform));
 return original.map(c=>c*(peak/p));
}
/** Existing black-background response, with no destination input. */
export function acEmissionResponse(light:readonly number[],desaturation=0){
 const p=Math.max(...light),start=.76;
 if(p<=start)return light.slice();
 const room=1-start,excess=p-start,n=start+room*excess/(room+excess);
 const a=desaturation*(1-1/(1+.15*(p-n)));
 return light.map(v=>v*n/p*(1-a)+n*a);
}
/** Direct premultiplied display-space encoding of the standalone emission. */
export function acEmissionLayer(rgb:readonly number[],coverage=0){
 const color=rgb.map(v=>Math.max(0,Math.min(1,v)));
 return [...color,Math.max(coverage,...color)];
}
/** Shared linear source response: apply emission coefficients and optional
 * radiance cap before the source is accumulated with other emitters. */
export const acSourceGLSL=`
 vec3 acSource(vec3 rgb,float gain,float uniformIntensity,bool cap){
  float p=max(rgb.r,max(rgb.g,rgb.b));
  float q=gain*p+uniformIntensity;
  if(cap)q=min(1.0,q);
  return p>0.0?rgb*(q/p):vec3(q);
 }`;
// AC's display response is the lab's Khronos shoulder without black lift.
export const acEmissionCompositeGLSL=`${acSourceGLSL}
 vec3 acResponse(vec3 rgb,float desaturation){
  float start=.76,p=uiPeak(rgb);
  if(p<=start)return rgb;
  float room=1.0-start,excess=p-start,n=start+room*excess/(room+excess);
  vec3 c=rgb*(n/p);
  float a=desaturation*(1.0-1.0/(1.0+.15*(p-n)));
  return mix(c,vec3(n),a);
 }
 // Shared core material response, independent of geometry or propagation.
 vec3 acCoreInk(vec3 displayInk,bool locked,float gain,float uniformIntensity,bool cap,float desaturation,float pale){
  vec3 ink=linearColour(displayInk);
  if(!locked)ink=acResponse(acSource(ink,gain,uniformIntensity,cap),desaturation);
  if(pale>0.0)ink=linearColour(mix(displayColour(ink),vec3(1.0),pale));
  return ink;
 }
 vec4 acEmissionLayer(vec3 rgb,float coverage){
  rgb=clamp(rgb,0.0,1.0);
  return vec4(rgb,max(coverage,uiPeak(rgb)));
 }
 // Pattern is a local brightness change of the original wallpaper, not
 // additive colored light. Default gain is neutral; explicit coupling
 // can supply the text emission intensity coefficients.
 vec3 acPatternTarget(vec3 original,vec3 base,float weight,float gain,float uniformIntensity){
  float p=uiPeak(original);
  if(p<=0.0||weight<=0.0)return base;
  float peak=min(1.0,uiPeak(base)+weight*(gain*p+uniformIntensity));
  return original*(peak/p);
 }
 // Signed reconstruction is only for explicitly backdrop-dependent effects.
 vec4 acOverlay(vec3 base,vec3 lit,float coverage){
  vec3 delta=lit-base;
  vec3 up=max(delta,vec3(0.0))/max(1.0-base,vec3(.000001));
  vec3 down=max(-delta,vec3(0.0))/max(base,vec3(.000001));
  float a=clamp(max(coverage,max(uiPeak(up),uiPeak(down))),0.0,1.0);
  return vec4(clamp(lit-base*(1.0-a),0.0,a),a);
 }
`;

// Shared by glyph and sphere emission after propagation.
export const acEmissionLimitGLSL=`
  vec3 limitGlowDisplayColor(vec3 rgb,vec3 start){
   float startPeak=uiPeak(start),peak=uiPeak(rgb);
   if(peak<=0.0||startPeak<=0.0)return vec3(0.0);
   float saturation=1.0-min(rgb.r,min(rgb.g,rgb.b))/peak;
   float startSaturation=1.0-min(start.r,min(start.g,start.b))/startPeak;
   float value=min(peak,startPeak)*acGlowColorLimit.y;
   float chromaScale=saturation>0.0?min(saturation,startSaturation)*acGlowColorLimit.x/saturation:0.0;
   return value*(1.0-(1.0-rgb/peak)*chromaScale);
  }
  vec3 limitEmissionColor(vec3 visible,vec3 light,float mass){
   if(acGlowColorLimit.x<0.0)return visible;
   if(mass<=0.0)return vec3(0.0);
   vec3 start=clamp(displayColour(acResponse(light/mass,acHighlight)),0.0,1.0);
   return linearColour(limitGlowDisplayColor(clamp(displayColour(visible),0.0,1.0),start));
  }
`;
