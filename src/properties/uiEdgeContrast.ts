/** Outer stroke is geometry; legacy edge-gap is read as a core color adjustment. */
export const AC_EDGE_CONTRAST_MODES=[["off","Off","Reference"],["outer-stroke","Contour stroke","Spatial effects"]] as const;
const RETIRED_EDGE_CONTRAST=["edge-gap","base","exclusion","dark","light","chroma","opponent","difference","multiply","darken","burn","screen","lighten","dodge","overlay","soft-light","hard-light","invert","blend-difference","blend-exclusion","hue","saturation","color","luminosity","material-light","drop-shadow","inner-shadow","inner-glow"] as const;
export type ACEdgeContrast=typeof AC_EDGE_CONTRAST_MODES[number][0]|typeof RETIRED_EDGE_CONTRAST[number];
export const validEdgeContrast=(mode:unknown)=>AC_EDGE_CONTRAST_MODES.some(([id])=>id===mode)||RETIRED_EDGE_CONTRAST.some(id=>id===mode);
export const acEdgeContrastIndex=(mode?:ACEdgeContrast)=>mode==='outer-stroke'?2:0;
export const acEdgeContrastStrength=(settings?:{edgeContrastStrength?:number})=>settings?.edgeContrastStrength??1;
export const AC_EDGE_OUTER_STROKE=2;
export const EDGE_GAP_DEFAULTS={saturation:.2,hue:0} as const;
// Retired independent offsets remain readable but inert in saved presets.
export type EdgeGapSettings={edgeSaturationGap?:number;edgeHueGap?:number;edgeOpacityGap?:number;edgeBrightnessGap?:number};
type CoreColorSettings=EdgeGapSettings&{edgeContrast?:ACEdgeContrast;edgeContrastStrength?:number};
export function coreColorGaps(settings?:CoreColorSettings){
 const legacy=settings?.edgeContrast==='edge-gap';
 const strength=legacy?acEdgeContrastStrength(settings):1;
 return [(settings?.edgeSaturationGap??(legacy?EDGE_GAP_DEFAULTS.saturation:0))*strength,(settings?.edgeHueGap??0)*strength] as const;
}
/** On an explicit edit, bake legacy strength into the offsets, not the shape. */
export function coreColorDelta(settings:CoreColorSettings,delta:Partial<Pick<EdgeGapSettings,'edgeSaturationGap'|'edgeHueGap'>>={}){
 const [edgeSaturationGap,edgeHueGap]=coreColorGaps(settings);
 return {edgeSaturationGap,edgeHueGap,...(settings.edgeContrast==='edge-gap'?{edgeContrast:'off' as const}:{}),...delta};
}
/** Transfer only saturation overflow into brightness. */
export function offsetEdgeSV(s:number,v:number,ds:number){
 const clamp=(n:number)=>Math.max(0,Math.min(1,n));
 const requested=s+ds;
 s=clamp(requested);
 return [s,clamp(v-(requested-s))] as const;
}
export function offsetEdgeHue(value:number,offset:number){return ((value+offset)%1+1)%1;}
export const acEdgeContrastGLSL=`
 vec2 offsetEdgeSV(vec2 sv,float offset){
  float requested=sv.x+offset;
  sv.x=clamp(requested,0.0,1.0);
  sv.y=clamp(sv.y-(requested-sv.x),0.0,1.0);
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
