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

/** Circular hue charts, with two different cuts. Unlike RGB subtraction,
 * hue interpolation does not consume scalar chromatic emission. The chart
 * cut is an explicit artistic convention for otherwise ambiguous blends.
 */
export function hueChartMoments(rgb:readonly number[],cut:number){
 const p=Math.max(...rgb),lo=Math.min(...rgb),c=p-lo;
 if(c<=0)return [0,0,0];
 let h=(p===rgb[0]?(rgb[1]-rgb[2])/c:p===rgb[1]?2+(rgb[2]-rgb[0])/c:4+(rgb[0]-rgb[1])/c)/6;
 h=((h-cut)%1+1)%1;
 return [c,c*h,c*h*h];
}
export function hueChartColor(moment:readonly number[],cut:number){
 if(moment[0]<=0)return [0,0,0];
 const h=((moment[1]/moment[0]+cut)%1+1)%1;
 return [0,4,2].map(n=>Math.max(0,Math.min(1,Math.abs((h*6+n)%6-3)-1)));
}
export const hueChartGLSL=`
 vec3 hueChartMoments(vec3 rgb,float cut){
  float p=uiPeak(rgb),c=p-min(rgb.r,min(rgb.g,rgb.b));
  if(c<=0.0)return vec3(0.0);
  float h=(p==rgb.r?(rgb.g-rgb.b)/c:p==rgb.g?2.0+(rgb.b-rgb.r)/c:4.0+(rgb.r-rgb.g)/c)/6.0;
  h=fract(h-cut);
  return c*vec3(1.0,h,h*h);
 }
 vec3 hueChartColor(vec3 moment,float cut){
  float h=moment.r>0.0?fract(moment.g/moment.r+cut):0.0;
  return clamp(abs(mod(h*6.0+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
 }
 float hueChartVariance(vec3 moment){
  if(moment.r<=0.0)return 0.0;
  float mean=moment.g/moment.r;
  return max(0.0,moment.b/moment.r-mean*mean);
 }
 vec3 hueBlend(vec3 stats,vec3 chartA,vec3 chartB,int mode){
  float c=max(0.0,stats.g),n=max(0.0,stats.r-c);
  // Same neutral suppression convention as the previous experiment,
  // but no subtraction of chromatic energy when hues conflict.
  float neutral=max(0.0,n-c);
  if(c<=0.0)return vec3(neutral);
  vec3 direction=mode==7?hueChartColor(chartA,0.0):mode==8?hueChartColor(chartB,0.5):
   hueChartVariance(chartA)<=hueChartVariance(chartB)?hueChartColor(chartA,0.0):hueChartColor(chartB,0.5);
  return direction*c+vec3(neutral);
 }
`;

/** Retain genuine neutral source energy smoothly. A chromatic contribution
 * suppresses neutral light proportionally rather than subtracting it.
 * A uniform pale source is not forced all the way to a saturated primary.
 * Cancellation of chromatic components cannot create neutral energy.
 */
export function smoothNeutralBlend(rgb:readonly number[],moments:readonly number[]){
 const lo=Math.min(...rgb),c=Math.max(0,moments[1]),n=Math.max(0,moments[0]-c);
 const neutral=c+n>0?n*n/(c+n):0;
 return rgb.map(v=>Math.max(0,v-lo)+neutral);
}
export const smoothNeutralBlendGLSL=`
 vec3 smoothNeutralBlend(vec3 rgb,vec3 stats){
  float lo=min(rgb.r,min(rgb.g,rgb.b));
  float c=max(0.0,stats.g),n=max(0.0,stats.r-c);
  float neutral=c+n>0.0?n*n/(c+n):0.0;
  return max(rgb-vec3(lo),vec3(0.0))+vec3(neutral);
 }
`;

/** No foreign color inside the protected source neighborhood.
 * The outer transition has the same width as the protected radius.
 */
export function sourceBlendWeight(distance:number,radius:number){
 if(radius<=0)return 1;
 const t=Math.max(0,Math.min(1,(distance-radius)/radius));
 return t*t*(3-2*t);
}
export const sourceCoherenceGLSL=`
 float sourceBlendWeight(float distancePx,float radius){
  return radius<=0.0?1.0:smoothstep(radius,2.0*radius,distancePx);
 }
 vec3 protectSourceColor(vec3 halo,vec3 sourceColor,float blend){
  float peak=uiPeak(halo);
  if(blend>=1.0||peak<=0.0)return halo;
  float sourcePeak=uiPeak(sourceColor);
  vec3 direction=sourcePeak>0.0?sourceColor/sourcePeak:vec3(1.0);
  return uiSetPeak(mix(direction,halo/peak,blend),peak);
 }
`;
