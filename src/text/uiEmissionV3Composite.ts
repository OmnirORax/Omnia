/** Reference math for destination-anchored aura: one RGB scale, never channel clipping. */
export function v3PatternTarget(original:readonly number[],base:readonly number[],weight:number,gain=1,uniform=0){
 const p=Math.max(...original);
 if(p<=0||weight<=0)return base.slice();
 const peak=Math.min(1,Math.max(...base)+weight*(gain*p+uniform));
 return original.map(c=>c*(peak/p));
}
/** Preserve the complete emitted color; scale only the added texture delta. */
export function v3TextureInHeadroom(lit:readonly number[],delta:readonly number[]){
 let scale=1;
 for(let i=0;i<3;i++)if(delta[i]>0)scale=Math.min(scale,(1-lit[i])/delta[i]);
 return delta.map(v=>v*Math.max(0,scale));
}
/** The black-background glow is the premultiplied source, independent of
 * the wallpaper. Its peak is the minimum opacity that can carry that color.
 * Stronger emission progressively obscures the destination without RGB clipping. */
export function v3LitBackground(base:readonly number[],light:readonly number[],desaturation=0){
 const p=Math.max(...light),start=.76;
 if(p<=start)return base.map((v,i)=>light[i]+v*(1-p));
 const room=1-start,excess=p-start,n=start+room*excess/(room+excess);
 const a=desaturation*(1-1/(1+.15*(p-n)));
 return base.map((v,i)=>light[i]*n/p*(1-a)+n*a+v*(1-n));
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
  float start=.76,p=uiPeak(rgb);
  if(p<=start)return rgb;
  float room=1.0-start,excess=p-start,n=start+room*excess/(room+excess);
  vec3 c=rgb*(n/p);
  float a=desaturation*(1.0-1.0/(1.0+.15*(p-n)));
  return mix(c,vec3(n),a);
 }
 vec3 v3LitBackground(vec3 base,vec3 light,float desaturation){
  vec3 emitted=v3Response(light,desaturation);
  return emitted+base*(1.0-uiPeak(emitted));
 }
 // Pattern is a local brightness change of the original wallpaper, not
 // additive colored light. Default gain is neutral; explicit coupling
 // can supply the text emission intensity coefficients.
 vec3 v3PatternTarget(vec3 original,vec3 base,float weight,float gain,float uniformIntensity){
  float p=uiPeak(original);
  if(p<=0.0||weight<=0.0)return base;
  float peak=min(1.0,uiPeak(base)+weight*(gain*p+uniformIntensity));
  return original*(peak/p);
 }
 // Emission has first claim on available brightness. Reduce only the
 // texture contribution, by a shared RGB factor rather than channel clipping.
 vec3 v3TextureInHeadroom(vec3 lit,vec3 delta){
  float scale=1.0;
  if(delta.r>0.0)scale=min(scale,(1.0-lit.r)/delta.r);
  if(delta.g>0.0)scale=min(scale,(1.0-lit.g)/delta.g);
  if(delta.b>0.0)scale=min(scale,(1.0-lit.b)/delta.b);
  return delta*max(0.0,scale);
 }
 // Encode the target display color against the known wallpaper, including
 // source-over emission, local backdrop, glyph fill and signed edge effects.
 vec4 v3Overlay(vec3 base,vec3 lit,float coverage){
  vec3 delta=lit-base;
  vec3 up=max(delta,vec3(0.0))/max(1.0-base,vec3(.000001));
  vec3 down=max(-delta,vec3(0.0))/max(base,vec3(.000001));
  float a=clamp(max(coverage,max(uiPeak(up),uiPeak(down))),0.0,1.0);
  return vec4(clamp(lit-base*(1.0-a),0.0,a),a);
 }
`;
