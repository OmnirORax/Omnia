/** One representative per structural edge contrast mechanism. No scene analysis. */
export const V3_EDGE_CONTRAST_MODES=[
 ['off','Off'],
 ['base','Base ink'],
 ['exclusion','Light exclusion'],
 ['dark','Dark rim'],
 ['light','Light rim'],
 ['chroma','Pure chroma'],
 ['opponent','Opposite hue'],
 ['difference','Color difference'],
] as const;
export type V3EdgeContrast=typeof V3_EDGE_CONTRAST_MODES[number][0];
export const v3EdgeContrastIndex=(mode?:V3EdgeContrast)=>Math.max(0,V3_EDGE_CONTRAST_MODES.findIndex(([id])=>id===mode));
export const v3EdgeContrastStrength=(settings?:{edgeContrastStrength?:number})=>settings?.edgeContrastStrength??1;
export const v3EdgeContrastGLSL=`
 // Fixed per-pixel color relations. All inputs are already available in the composite.
 vec3 v3EdgeTarget(vec3 ink,vec3 material,vec3 backdrop){
  if(v3EdgeContrast==1)return material;
  if(v3EdgeContrast==2)return backdrop;
  if(v3EdgeContrast==3)return vec3(0.0);
  if(v3EdgeContrast==4)return vec3(1.0);
  vec3 c=displayColour(ink);
  if(v3EdgeContrast==5)return linearColour(v3HueSource(c,true));
  if(v3EdgeContrast==6){
   float hi=max(c.r,max(c.g,c.b)),lo=min(c.r,min(c.g,c.b));
   return linearColour(vec3(hi+lo)-c);
  }
  if(v3EdgeContrast==7)return linearColour(abs(c-displayColour(material)));
  return ink;
 }
`;
