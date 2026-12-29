/** Display-space artistic emission, independent of all previous lab
 * bloom, hue charts and V4 radiance. Colors in [0,1], intensity >= 0.
 * A normalized chromatic vote has RGB = chromatic shape * c, A = 1-c.
 * Pure neutral sources cast no hue vote. Scalar emission is independent.
 */
export function emissionGain(intensity:number){
 const i=Math.max(0,intensity);return i/(1+i);
}
export function emissionFalloff(distance:number,spread:number){
 if(spread<=0||distance>=spread)return 0;
 const t=distance/spread,taper=1-t*t;
 return taper*taper/(1+distance);
}
/** Exposure is applied to attenuated light before display limiting. */
export function emissionPower(intensity:number,distance:number,spread:number,exposed:boolean){
 const falloff=emissionFalloff(distance,spread);
 return exposed?emissionGain(Math.max(0,intensity)*falloff):emissionGain(intensity)*falloff;
}
export function emissionBlendWeight(distance:number,spread:number,protection:number){
 if(distance<=protection||spread<=protection)return 0;
 const t=1-emissionFalloff(distance-protection,spread-protection);
 return t*t*(3-2*t);
}
export function sourceDirection(rgb:readonly number[]){
 const p=Math.max(...rgb);return p>0?rgb.map(v=>v/p):[1,1,1];
}
export function sourceVote(rgb:readonly number[]){
 const dir=sourceDirection(rgb),n=Math.min(...dir),c=1-n;
 const residual=dir.map(v=>v-n),sum=residual.reduce((a,b)=>a+b,0);
 // Weight the saturation-bearing direction by source chroma. True white
 // contributes zero hue vote, but still emits through the scalar geometry.
 return sum>0?[...residual.map(v=>v*c*c/sum),c*n]:[0,0,0,0];
}
export function resolveVote(vote:readonly number[],anchor:readonly number[],recover:boolean){
 let rgb=vote.slice(0,3);
 const c=rgb.reduce((a,b)=>a+b,0),n=vote[3];
 if(c+n<=0||c<=0)return sourceDirection(anchor);
 if(recover){
  const lo=Math.min(...rgb),dir=sourceDirection(anchor),aMin=Math.min(...dir);
  const a=dir.map(v=>v-aMin),sum=a.reduce((x,y)=>x+y,0);
  // Only the part of the mean that lost hue to cancellation is replaced.
  // The actual nearby source supplies the otherwise undefined hue.
  if(sum>0)rgb=rgb.map((v,i)=>v-lo+lo*aMin+3*lo*(1-aMin)*a[i]/sum);
 }
 const p=Math.max(...rgb),sat=c/(c+n);
 return p>0?rgb.map(v=>1-sat+sat*v/p):sourceDirection(anchor);
}
export const reworkMathGLSL=`
 float peak(vec3 rgb){return max(rgb.r,max(rgb.g,rgb.b));}
 float low(vec3 rgb){return min(rgb.r,min(rgb.g,rgb.b));}
 float sumRGB(vec3 rgb){return rgb.r+rgb.g+rgb.b;}
 vec3 sourceDirection(vec3 rgb){float p=peak(rgb);return p>0.0?rgb/p:vec3(1.0);}
 float emissionGain(float intensity){float i=max(0.0,intensity);return i/(1.0+i);}
 float emissionFalloff(float distancePx,float spread){
  if(spread<=0.0||distancePx>=spread)return 0.0;
  float t=distancePx/spread,taper=1.0-t*t;
  return taper*taper/(1.0+distancePx);
 }
 float emissionPower(float intensity,float distancePx,float spread,bool exposed){
  float falloff=emissionFalloff(distancePx,spread);
  return exposed?emissionGain(max(0.0,intensity)*falloff):emissionGain(intensity)*falloff;
 }
 float emissionBlendWeight(float distancePx,float spread,float protection){
  if(distancePx<=protection||spread<=protection)return 0.0;
  float t=1.0-emissionFalloff(distancePx-protection,spread-protection);
  return t*t*(3.0-2.0*t);
 }
 vec4 sourceVote(vec3 rgb){
  vec3 dir=sourceDirection(rgb);
  float n=low(dir),c=1.0-n;
  vec3 residual=dir-vec3(n);
  float s=sumRGB(residual);
  return s>0.0?vec4(residual*(c*c/s),c*n):vec4(0.0);
 }
 float voteMass(vec4 v){return sumRGB(v.rgb)+v.a;}
 vec3 resolveVote(vec4 vote,vec3 anchor,bool recover){
  vec3 rgb=vote.rgb;
  float c=sumRGB(rgb),n=vote.a;
  if(c+n<=0.0||c<=0.0)return sourceDirection(anchor);
  if(recover){
   float lo=low(rgb);
   vec3 dir=sourceDirection(anchor);
   float aMin=low(dir);
   vec3 a=dir-vec3(aMin);
   float s=sumRGB(a);
   if(s>0.0)rgb=rgb-vec3(lo)+vec3(lo*aMin)+3.0*lo*(1.0-aMin)*a/s;
  }
  float p=peak(rgb),sat=c/(c+n);
  return p>0.0?vec3(1.0-sat)+sat*rgb/p:sourceDirection(anchor);
 }
`;
