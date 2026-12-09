/** Shared display-space paint math for glyph coverage and UI coverage. */
export const spatialCoverageCompositeGLSL=`
 vec2 flip(vec2 uv){return vec2(uv.x,1.0-uv.y);}
 vec2 spatialFieldUV(vec2 screen,vec2 size){return flip(fract(screen/size));}
 vec4 over(vec4 top,vec4 bottom){return top+(1.0-top.a)*bottom;}
 float spatialHaloAlpha(vec3 coverage){
  return 1.0-(1.0-coverage.r)*(1.0-coverage.g)*(1.0-coverage.b);
 }
 vec4 spatialInk(vec4 ink,float coverage){return vec4(ink.rgb*ink.a,ink.a)*coverage;}
`;
