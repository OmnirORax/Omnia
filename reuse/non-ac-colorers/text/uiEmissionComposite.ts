import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {uiEmissionMathGLSL} from '../properties/uiEmission.ts';

/**
 * Source stays sharp; cached coverage and a blurred linear color field approximate
 * propagation. Add linear light over the sampled wallpaper, then encode a
 * premultiplied transparent layer for the existing DOM presentation.
 */
export const uiEmissionCompositeGLSL=`
 ${SCENE_COLOR_SPACE_GLSL}
 ${uiEmissionMathGLSL}
 vec4 uiIlluminatedOverlay(vec4 fill,float coverage,vec3 base,vec3 illuminated){
  vec3 baseDisplay=displayColour(base);
  vec3 lit=displayColour(illuminated);
  vec3 delta=max(lit-baseDisplay,vec3(0.0));
  // Minimum alpha able to represent the desired additive delta on this backdrop.
  vec3 needed=delta/max(vec3(1.0)-baseDisplay,vec3(.000001));
  float alpha=clamp(uiPeak(needed),0.0,1.0);
  vec4 haloLayer=vec4(clamp(delta+baseDisplay*alpha,0.0,alpha),alpha);
  return over(vec4(fill.rgb*coverage,coverage),haloLayer);
 }
 vec4 uiEmissionComposite(vec4 fill,float coverage,vec3 backdrop,vec4 emission,vec3 haloCoverage,vec3 backgroundTuning){
  vec3 base=uiBackground(linearColour(backdrop),backgroundTuning);
  vec3 light=emission.rgb*dot(haloCoverage,vec3(1.0));
  return uiIlluminatedOverlay(fill,coverage,base,clamp(base+light,0.0,1.0));
 }
`;
