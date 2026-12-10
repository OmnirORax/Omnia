/** Only the surviving contour effect is executable. Retired IDs are accepted
 * as inert saved data so older workspaces and exported presets remain readable. */
export const AC_EDGE_CONTRAST_MODES=[["off","Off","Reference"],["edge-gap","Edge separation","Spatial effects"]] as const;
const RETIRED_EDGE_CONTRAST=["base","exclusion","dark","light","chroma","opponent","difference","multiply","darken","burn","screen","lighten","dodge","overlay","soft-light","hard-light","invert","blend-difference","blend-exclusion","hue","saturation","color","luminosity","material-light","outer-stroke","drop-shadow","inner-shadow","inner-glow"] as const;
export type ACEdgeContrast=typeof AC_EDGE_CONTRAST_MODES[number][0]|typeof RETIRED_EDGE_CONTRAST[number];
export const validEdgeContrast=(mode:unknown)=>AC_EDGE_CONTRAST_MODES.some(([id])=>id===mode)||RETIRED_EDGE_CONTRAST.some(id=>id===mode);
export const acEdgeContrastIndex=(mode?:ACEdgeContrast)=>mode==='edge-gap'?1:0;
export const acEdgeContrastStrength=(settings?:{edgeContrastStrength?:number})=>settings?.edgeContrastStrength??1;
export const AC_EDGE_GAP=1;
export const acUsesInnerContour=(mode:number)=>mode===AC_EDGE_GAP;
export const EDGE_GAP_DEFAULTS={saturation:.2,hue:0,opacity:0,brightness:0} as const;
export type EdgeGapSettings={edgeSaturationGap?:number;edgeHueGap?:number;edgeOpacityGap?:number;edgeBrightnessGap?:number};
export function edgeGaps(settings?:EdgeGapSettings){
 return [settings?.edgeSaturationGap??EDGE_GAP_DEFAULTS.saturation,settings?.edgeHueGap??EDGE_GAP_DEFAULTS.hue,settings?.edgeOpacityGap??EDGE_GAP_DEFAULTS.opacity,settings?.edgeBrightnessGap??EDGE_GAP_DEFAULTS.brightness] as const;
}
/** Apply the signed offset; reverse only when the preferred direction
 * cannot accommodate the full amount. If neither fits, maximize separation. */
export function offsetEdgeValue(value:number,offset:number,limit=1){
 const preferred=value+offset;
 if(preferred>=0&&preferred<=limit)return preferred;
 const reversed=value-offset;
 if(reversed>=0&&reversed<=limit)return reversed;
 return value>=limit*.5?0:limit;
}
/** Saturation first, then brightness; overflow crosses to the other axis
 * with the opposite sign, without reversing or cycling. */
export function offsetEdgeSV(s:number,v:number,ds:number,dv:number){
 const clamp=(n:number)=>Math.max(0,Math.min(1,n));
 const requestedS=s+ds;
 s=clamp(requestedS);
 v=clamp(v-(requestedS-s));
 const requestedV=v+dv;
 v=clamp(requestedV);
 s=clamp(s-(requestedV-v));
 return [s,v] as const;
}
export function offsetEdgeHue(value:number,offset:number){return ((value+offset)%1+1)%1;}
export const acEdgeContrastGLSL=`
 float offsetEdgeValue(float v,float offset,float limit){
  float preferred=v+offset;
  if(preferred>=0.0&&preferred<=limit)return preferred;
  float reversed=v-offset;
  if(reversed>=0.0&&reversed<=limit)return reversed;
  return v>=limit*.5?0.0:limit;
 }
 vec2 offsetEdgeSV(vec2 sv,vec2 offsets){
  float requestedS=sv.x+offsets.x;
  sv.x=clamp(requestedS,0.0,1.0);
  sv.y=clamp(sv.y-(requestedS-sv.x),0.0,1.0);
  float requestedV=sv.y+offsets.y;
  sv.y=clamp(requestedV,0.0,1.0);
  sv.x=clamp(sv.x-(requestedV-sv.y),0.0,1.0);
  return sv;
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
`;
