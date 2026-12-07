/** Reference math for destination-anchored aura: one RGB scale, never channel clipping. */
export function v3PatternTarget(original:readonly number[],base:readonly number[],weight:number){
 const p=Math.max(...original);
 if(p<=0||weight<=0)return base.slice();
 const peak=Math.min(1,Math.max(...base)+weight*p);
 return original.map(c=>c*(peak/p));
}
// V3's display response is the lab's Khronos shoulder without black lift.
export const v3EmissionCompositeGLSL=`
 vec3 v3Source(vec3 rgb,float gain,float uniformIntensity,bool cap){
  float p=uiPeak(rgb);
  float q=gain*p+uniformIntensity;
  if(cap)q=min(1.0,q);
  return p>0.0?rgb*(q/p):vec3(q);
 }
 vec3 v3Response(vec3 rgb,float desaturation){
  float p=uiPeak(rgb);
  if(p<.76)return rgb;
  float d=.24,n=1.0-d*d/(p+d-.76);
  vec3 c=rgb*(n/p);
  float a=desaturation*(1.0-1.0/(1.0+.15*(p-n)));
  return mix(c,vec3(n),a);
 }
 // Pattern is a local brightness change of the original wallpaper, not
 // additive colored light. Exact black has no color direction to brighten.
 vec3 v3PatternTarget(vec3 original,vec3 base,float weight){
  float p=uiPeak(original);
  if(p<=0.0||weight<=0.0)return base;
  float peak=min(1.0,uiPeak(base)+weight*p);
  return original*(peak/p);
 }
 // Add only the available portion of the independent texture contribution.
 // Use one scale for its RGB delta, rather than clipping individual channels.
 vec3 v3AddTextureGlow(vec3 lit,vec3 delta){
  vec3 up=max(delta,vec3(0.0))/max(1.0-lit,vec3(.000001));
  vec3 down=max(-delta,vec3(0.0))/max(lit,vec3(.000001));
  return lit+delta/max(1.0,max(uiPeak(up),uiPeak(down)));
 }
 // Encode the target display color against the known wallpaper. Unlike
 // additive-only alpha encoding this can represent a hue-preserving
 // shoulder that lowers one channel while raising another.
 vec4 v3Overlay(vec3 base,vec3 lit,float coverage){
  vec3 delta=lit-base;
  vec3 up=max(delta,vec3(0.0))/max(1.0-base,vec3(.000001));
  vec3 down=max(-delta,vec3(0.0))/max(base,vec3(.000001));
  float a=clamp(max(coverage,max(uiPeak(up),uiPeak(down))),0.0,1.0);
  return vec4(clamp(lit-base*(1.0-a),0.0,a),a);
 }
`;
