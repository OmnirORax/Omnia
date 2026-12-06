// V3's display response is the lab's Khronos shoulder without black lift.
export const v3EmissionCompositeGLSL=`
 vec3 v3Source(vec3 rgb,float gain,float uniformIntensity,bool cap){
  float p=uiPeak(rgb);
  float q=gain*p+uniformIntensity;
  if(cap)q=min(1.0,q);
  return p>0.0?rgb*(q/p):vec3(q);
 }
 vec3 v3Response(vec3 rgb,float desaturation){
  float p=uiPeak(rgb);
  if(p<.76)return rgb;
  float d=.24,n=1.0-d*d/(p+d-.76);
  vec3 c=rgb*(n/p);
  float a=desaturation*(1.0-1.0/(1.0+.15*(p-n)));
  return mix(c,vec3(n),a);
 }
 // Encode the target display color against the known wallpaper. Unlike
 // additive-only alpha encoding this can represent a hue-preserving
 // shoulder that lowers one channel while raising another.
 vec4 v3Overlay(vec3 base,vec3 lit,float coverage){
  vec3 delta=lit-base;
  vec3 up=max(delta,vec3(0.0))/max(1.0-base,vec3(.000001));
  vec3 down=max(-delta,vec3(0.0))/max(base,vec3(.000001));
  float a=clamp(max(coverage,max(uiPeak(up),uiPeak(down))),0.0,1.0);
  return vec4(clamp(lit-base*(1.0-a),0.0,a),a);
 }
`;
