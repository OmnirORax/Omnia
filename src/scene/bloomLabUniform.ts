import {tailFalloff} from './bloomLabFalloff.ts';

/** Equal peak display RGB for every source. Black has no hue; it lifts
 * neutrally, as in V4. Only the core preserves original brightness at zero. */
export function uniformSourceDirection(rgb:readonly number[]){
 const p=Math.max(...rgb);
 return p>0?rgb.map(v=>v/p):rgb.map(()=>1);
}
export function uniformCore(rgb:readonly number[],intensity:number){
 const p=Math.max(...rgb),power=p+(1-p)*Math.min(1,Math.max(0,intensity));
 return uniformSourceDirection(rgb).map(v=>v*power);
}
/** Experimental contrast bound: halo stays below half the fully lifted
 * source peak, with a continuous response, never a hard gain plateau.
 * The falloff is entirely geometry based, not color or ink density based.
 */
export function uniformGlowPeak(intensity:number,distance:number,spread:number,halfDistance:number){
 const i=Math.max(0,intensity);
 return .5*i/(1+i)*tailFalloff(distance,spread,halfDistance);
}
export const uniformGlowGLSL=`
 vec3 uniformSourceDirection(vec3 rgb){
  float p=uiPeak(rgb);
  return p>0.0?rgb/p:vec3(1.0);
 }
 vec3 uniformCore(vec3 rgb,float intensity){
  float p=uiPeak(rgb);
  return uniformSourceDirection(rgb)*mix(p,1.0,clamp(intensity,0.0,1.0));
 }
 float uniformGlowPeak(float intensity,float distancePx,float spread,float halfDistance){
  float i=max(0.0,intensity);
  return .5*i/(1.0+i)*tailFalloff(distancePx,spread,halfDistance);
 }
`;
