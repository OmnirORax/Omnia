/** First-pass contrast categories. Existing ids and indices are stable for saved presets. */
export const AC_EDGE_CONTRAST_MODES=[
 ["off","Off","Reference"],
 ["base","Base ink","Original experiments"],
 ["exclusion","Light exclusion","Original experiments"],
 ["dark","Dark rim","Original experiments"],
 ["light","Light rim","Original experiments"],
 ["chroma","Pure chroma","Original experiments"],
 ["opponent","Opposite hue","Original experiments"],
 ["difference","Color difference","Original experiments"],
 ["multiply","Multiply","Darkening"],
 ["darken","Darken","Darkening"],
 ["burn","Color burn","Darkening"],
 ["screen","Screen","Lightening"],
 ["lighten","Lighten","Lightening"],
 ["dodge","Color dodge","Lightening"],
 ["overlay","Overlay","Contrast"],
 ["soft-light","Soft light","Contrast"],
 ["hard-light","Hard light","Contrast"],
 ["invert","Invert","Inversion / difference"],
 ["blend-difference","Difference (blend)","Inversion / difference"],
 ["blend-exclusion","Exclusion (blend)","Inversion / difference"],
 ["hue","Hue","Color components"],
 ["saturation","Saturation","Color components"],
 ["color","Color","Color components"],
 ["luminosity","Luminosity","Color components"],
 ["material-light","Material + light","Illumination"],
 ["outer-stroke","Outer stroke","Spatial effects"],
 ["drop-shadow","Drop shadow","Spatial effects"],
 ["inner-shadow","Inner shadow","Spatial effects"],
 ["inner-glow","Inner glow","Spatial effects"],
 ["edge-gap","Edge separation","Spatial effects"],
] as const;
export type ACEdgeContrast=typeof AC_EDGE_CONTRAST_MODES[number][0];
export const acEdgeContrastIndex=(mode?:ACEdgeContrast)=>Math.max(0,AC_EDGE_CONTRAST_MODES.findIndex(([id])=>id===mode));
export const acEdgeContrastStrength=(settings?:{edgeContrastStrength?:number})=>settings?.edgeContrastStrength??1;
export const AC_EDGE_OUTER_STROKE=acEdgeContrastIndex('outer-stroke');
export const AC_EDGE_DROP_SHADOW=acEdgeContrastIndex('drop-shadow');
export const AC_EDGE_INNER_SHADOW=acEdgeContrastIndex('inner-shadow');
export const AC_EDGE_INNER_GLOW=acEdgeContrastIndex('inner-glow');
export const AC_EDGE_GAP=acEdgeContrastIndex('edge-gap');
/** The B/W switch bypasses edge separation without changing the saved mode. */
export const effectiveEdgeContrastIndex=(settings?:{edgeContrast?:ACEdgeContrast;neutralEdgesOnly?:boolean})=>settings?.neutralEdgesOnly&&settings.edgeContrast==='edge-gap'?0:acEdgeContrastIndex(settings?.edgeContrast);
export const acUsesInnerContour=(mode:number)=>mode===AC_EDGE_GAP||mode>0&&mode<AC_EDGE_OUTER_STROKE;
export const EDGE_GAP_DEFAULTS={saturation:.2,hue:0,opacity:0,brightness:0} as const;
export type EdgeGapSettings={edgeSaturationGap?:number;edgeHueGap?:number;edgeOpacityGap?:number;edgeBrightnessGap?:number};
export function edgeGaps(settings?:EdgeGapSettings){
 return [settings?.edgeSaturationGap??EDGE_GAP_DEFAULTS.saturation,settings?.edgeHueGap??EDGE_GAP_DEFAULTS.hue,settings?.edgeOpacityGap??EDGE_GAP_DEFAULTS.opacity,settings?.edgeBrightnessGap??EDGE_GAP_DEFAULTS.brightness] as const;
}
/** Closest feasible value outside the reference's forbidden interval. */
export function pushEdgeGap(value:number,reference:number,gap:number){
 if(gap<=0||Math.abs(value-reference)>=gap)return value;
 const low=reference-gap,high=reference+gap;
 if(low<0&&high>1)return reference>=.5?0:1;
 if(low<0)return high;
 if(high>1)return low;
 return value<reference?low:value>reference?high:reference>=.5?low:high;
}
export function pushEdgeHueGap(value:number,reference:number,gap:number){
 const wrap=(v:number)=>((v%1)+1)%1;
 const delta=wrap(value-reference+.5)-.5;
 return gap<=0||Math.abs(delta)>=gap?value:wrap(reference+(delta<0?-gap:gap));
}
export const acEdgeContrastGLSL=`
 float pushEdgeGap(float v,float r,float gap){
  if(gap<=0.0||abs(v-r)>=gap)return v;
  float lo=r-gap,hi=r+gap;
  if(lo<0.0&&hi>1.0)return r>=.5?0.0:1.0;
  if(lo<0.0)return hi;
  if(hi>1.0)return lo;
  return v<r?lo:v>r?hi:r>=.5?lo:hi;
 }
 float pushEdgeHueGap(float v,float r,float gap){
  float d=fract(v-r+.5)-.5;
  return gap<=0.0||abs(d)>=gap?v:fract(r+(d<0.0?-gap:gap));
 }
 vec3 edgeHSV(vec3 rgb){
  float hi=uiPeak(rgb),lo=min(rgb.r,min(rgb.g,rgb.b)),d=hi-lo;
  float h=d<=0.0?0.0:hi==rgb.r?(rgb.g-rgb.b)/d:hi==rgb.g?(rgb.b-rgb.r)/d+2.0:(rgb.r-rgb.g)/d+4.0;
  return vec3(fract(h/6.0),hi>0.0?d/hi:0.0,hi);
 }
 vec3 edgeRGB(vec3 hsv){
  vec3 unit=clamp(abs(mod(vec3(hsv.x*6.0)+vec3(0.0,4.0,2.0),6.0)-3.0)-1.0,0.0,1.0);
  return hsv.z*mix(vec3(1.0),unit,hsv.y);
 }
 float edgeLum(vec3 c){return dot(c,vec3(.3,.59,.11));}
 float edgeSat(vec3 c){return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));}
 vec3 edgeSetLum(vec3 c,float l){
  c+=vec3(l-edgeLum(c));
  float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));
  if(n<0.0)c=vec3(l)+(c-vec3(l))*l/max(l-n,.000001);
  if(x>1.0)c=vec3(l)+(c-vec3(l))*(1.0-l)/max(x-l,.000001);
  return clamp(c,0.0,1.0);
 }
 vec3 edgeSetSat(vec3 c,float s){
  float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));
  return x>n?(c-vec3(n))*(s/(x-n)):vec3(0.0);
 }
 float edgeDodge(float b,float s){return b<=0.0?0.0:s>=1.0?1.0:min(1.0,b/(1.0-s));}
 float edgeBurn(float b,float s){return b>=1.0?1.0:s<=0.0?0.0:1.0-min(1.0,(1.0-b)/s);}
 vec3 edgeHardLight(vec3 b,vec3 s){return mix(2.0*b*s,1.0-2.0*(1.0-b)*(1.0-s),step(vec3(.5),s));}
 float edgeSoftLight(float b,float s){
  float d=b<=.25?((16.0*b-12.0)*b+4.0)*b:sqrt(b);
  return s<=.5?b-(1.0-2.0*s)*b*(1.0-b):b+(2.0*s-1.0)*(d-b);
 }
 // Legacy experiments keep their original operands. Standard blend modes use the
 // visible glyph as source and the actual illuminated surroundings as backdrop.
 vec3 acEdgeTarget(vec3 ink,vec3 material,vec3 backdrop,vec3 illuminated,vec3 source,vec3 light){
  if(acEdgeContrast==1)return material;
  if(acEdgeContrast==2)return backdrop;
  if(acEdgeContrast==3)return vec3(0.0);
  if(acEdgeContrast==4)return vec3(1.0);
  vec3 c=displayColour(ink);
  if(acEdgeContrast==5)return linearColour(acHueSource(c,true));
  if(acEdgeContrast==6){
   float hi=max(c.r,max(c.g,c.b)),lo=min(c.r,min(c.g,c.b));
   return linearColour(vec3(hi+lo)-c);
  }
  if(acEdgeContrast==7)return linearColour(abs(c-displayColour(material)));
  if(acEdgeContrast==24)return acResponse(material+light,acHighlight);
  vec3 b=clamp(displayColour(illuminated),0.0,1.0),s=clamp(displayColour(source),0.0,1.0),r=s;
  if(acEdgeContrast==8)r=b*s;
  else if(acEdgeContrast==9)r=min(b,s);
  else if(acEdgeContrast==10)r=vec3(edgeBurn(b.r,s.r),edgeBurn(b.g,s.g),edgeBurn(b.b,s.b));
  else if(acEdgeContrast==11)r=1.0-(1.0-b)*(1.0-s);
  else if(acEdgeContrast==12)r=max(b,s);
  else if(acEdgeContrast==13)r=vec3(edgeDodge(b.r,s.r),edgeDodge(b.g,s.g),edgeDodge(b.b,s.b));
  else if(acEdgeContrast==14)r=edgeHardLight(s,b);
  else if(acEdgeContrast==15)r=vec3(edgeSoftLight(b.r,s.r),edgeSoftLight(b.g,s.g),edgeSoftLight(b.b,s.b));
  else if(acEdgeContrast==16)r=edgeHardLight(b,s);
  else if(acEdgeContrast==17)r=1.0-b;
  else if(acEdgeContrast==18)r=abs(b-s);
  else if(acEdgeContrast==19)r=b+s-2.0*b*s;
  else if(acEdgeContrast==20)r=edgeSetLum(edgeSetSat(s,edgeSat(b)),edgeLum(b));
  else if(acEdgeContrast==21)r=edgeSetLum(edgeSetSat(b,edgeSat(s)),edgeLum(b));
  else if(acEdgeContrast==22)r=edgeSetLum(s,edgeLum(b));
  else if(acEdgeContrast==23)r=edgeSetLum(b,edgeLum(s));
  else return ink;
  return linearColour(clamp(r,0.0,1.0));
 }
`;
