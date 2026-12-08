import {uiEmissionV4MathGLSL,V4_RADIANCE_SCALE} from '../properties/uiEmissionV4.ts';

/** Use the same sharp-backdrop overlay encoding as AC; only the light math differs. */
export const uiEmissionV4CompositeGLSL=`
 ${uiEmissionV4MathGLSL}
 vec4 uiEmissionV4Composite(vec4 fill,float coverage,vec3 backdrop,vec3 radiance,vec3 haloCoverage,vec3 backgroundTuning,bool compress){
  vec3 base=uiBackground(linearColour(backdrop),backgroundTuning);
  vec3 light=radiance*dot(haloCoverage,vec3(1.0));
  return uiIlluminatedOverlay(fill,coverage,base,v4AddLight(base,light,compress));
 }
 vec3 v4DecodeRadiance(vec3 encoded){return encoded*${V4_RADIANCE_SCALE}.0;}
`;
