/** First-pass contrast categories. Existing ids and indices are stable for saved presets. */
export const V3_EDGE_CONTRAST_MODES=[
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
] as const;
export type V3EdgeContrast=typeof V3_EDGE_CONTRAST_MODES[number][0];
export const v3EdgeContrastIndex=(mode?:V3EdgeContrast)=>Math.max(0,V3_EDGE_CONTRAST_MODES.findIndex(([id])=>id===mode));
export const v3EdgeContrastStrength=(settings?:{edgeContrastStrength?:number})=>settings?.edgeContrastStrength??1;
export const V3_EDGE_OUTER_STROKE=v3EdgeContrastIndex('outer-stroke');
export const V3_EDGE_DROP_SHADOW=v3EdgeContrastIndex('drop-shadow');
export const V3_EDGE_INNER_SHADOW=v3EdgeContrastIndex('inner-shadow');
export const V3_EDGE_INNER_GLOW=v3EdgeContrastIndex('inner-glow');
export const v3UsesInnerContour=(mode:number)=>mode>0&&mode<V3_EDGE_OUTER_STROKE;
export const v3EdgeContrastGLSL=`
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
 vec3 v3EdgeTarget(vec3 ink,vec3 material,vec3 backdrop,vec3 illuminated,vec3 source,vec3 light){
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
  if(v3EdgeContrast==24)return v3Response(material+light,v3Highlight);
  vec3 b=clamp(displayColour(illuminated),0.0,1.0),s=clamp(displayColour(source),0.0,1.0),r=s;
  if(v3EdgeContrast==8)r=b*s;
  else if(v3EdgeContrast==9)r=min(b,s);
  else if(v3EdgeContrast==10)r=vec3(edgeBurn(b.r,s.r),edgeBurn(b.g,s.g),edgeBurn(b.b,s.b));
  else if(v3EdgeContrast==11)r=1.0-(1.0-b)*(1.0-s);
  else if(v3EdgeContrast==12)r=max(b,s);
  else if(v3EdgeContrast==13)r=vec3(edgeDodge(b.r,s.r),edgeDodge(b.g,s.g),edgeDodge(b.b,s.b));
  else if(v3EdgeContrast==14)r=edgeHardLight(s,b);
  else if(v3EdgeContrast==15)r=vec3(edgeSoftLight(b.r,s.r),edgeSoftLight(b.g,s.g),edgeSoftLight(b.b,s.b));
  else if(v3EdgeContrast==16)r=edgeHardLight(b,s);
  else if(v3EdgeContrast==17)r=1.0-b;
  else if(v3EdgeContrast==18)r=abs(b-s);
  else if(v3EdgeContrast==19)r=b+s-2.0*b*s;
  else if(v3EdgeContrast==20)r=edgeSetLum(edgeSetSat(s,edgeSat(b)),edgeLum(b));
  else if(v3EdgeContrast==21)r=edgeSetLum(edgeSetSat(b,edgeSat(s)),edgeLum(b));
  else if(v3EdgeContrast==22)r=edgeSetLum(s,edgeLum(b));
  else if(v3EdgeContrast==23)r=edgeSetLum(b,edgeLum(s));
  else return ink;
  return linearColour(clamp(r,0.0,1.0));
 }
`;
