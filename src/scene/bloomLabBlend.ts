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

/** Interpolate between direct display-space attenuation and the display
 * transfer of linear light. Both endpoints retain the same color direction.
 * The geometric midpoint avoids reintroducing a full bright low-energy tail.
 */
export function chromaticBrightness(peak:number,response:number){
 const p=Math.min(1,Math.max(0,peak));
 if(p===0||response===0)return p;
 const encoded=p<=.0031308?12.92*p:1.055*p**(1/2.4)-.055;
 return p**(1-response)*encoded**response;
}
export const chromaticBrightnessGLSL=`
 float chromaticBrightness(float peak,float response){
  float p=clamp(peak,0.0,1.0);
  if(p==0.0||response==0.0)return p;
  float encoded=displayColour(vec3(p)).r;
  return pow(p,1.0-response)*pow(encoded,response);
 }
`;
