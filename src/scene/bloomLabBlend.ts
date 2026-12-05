/** Lab-only RGB color-mixing experiment. All inputs are in linear light.
 * Per-emitter moments: peak, chroma, chroma-weighted saturation.
 * Neutrals contribute light but no chroma-weighted saturation.
 */
export function blendMoments(rgb:readonly number[]){
 const p=Math.max(...rgb),c=p-Math.min(...rgb);
 return [p,c,p>0?c*c/p:0];
}
export function restoreBlend(rgb:readonly number[],moments:readonly number[],continuous:boolean){
 const p=Math.max(...rgb),lo=Math.min(...rgb),c=p-lo,C=moments[1];
 if(!(c>0&&C>0&&p>0))return rgb.slice();
 const saturation=Math.min(1,moments[2]/C);
 const coherence=Math.min(1,c/C);
 const s=continuous?saturation*Math.sqrt(coherence):saturation;
 return rgb.map(v=>p*(1-s+s*(v-lo)/c));
}
export const blendRestoreGLSL=`
 vec3 restoreBlend(vec3 rgb,vec3 moments,bool continuous){
  float p=uiPeak(rgb),lo=min(rgb.r,min(rgb.g,rgb.b)),c=p-lo,C=moments.g;
  if(!(c>0.0&&C>0.0&&p>0.0))return rgb;
  float saturation=clamp(moments.b/C,0.0,1.0);
  float coherence=clamp(c/C,0.0,1.0);
  float s=continuous?saturation*sqrt(coherence):saturation;
  return p*(vec3(1.0-s)+s*(rgb-lo)/c);
 }
`;

/** Keep the actual residual chroma, never normalize a tiny hue difference
 * into a bright saturated color. Neutral light is independent of cancellation.
 * A true neutral emitter remains neutral; concurrent chroma suppresses it.
 * The subtraction rule is an artistic mixing convention, not physical optics.
 */
export function chromaticBlend(rgb:readonly number[],moments:readonly number[]){
 const lo=Math.min(...rgb),chroma=Math.max(0,moments[1]);
 const neutral=Math.max(0,moments[0]-chroma);
 const retainedNeutral=Math.max(0,neutral-chroma);
 return rgb.map(v=>Math.max(0,v-lo)+retainedNeutral);
}
export const chromaticBlendGLSL=`
 vec3 chromaticBlend(vec3 rgb,vec3 moments){
  float lo=min(rgb.r,min(rgb.g,rgb.b));
  float chroma=max(0.0,moments.g);
  float neutral=max(0.0,moments.r-chroma);
  return max(rgb-vec3(lo),vec3(0.0))+vec3(max(0.0,neutral-chroma));
 }
`;
