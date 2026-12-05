/** Lab-only falloff: half of the source-relative brightness at halfDistance
 * before the finite-reach taper. Inverse square has fixed initial slope;
 * the quadratic cutoff has zero initial slope and zero at reach.
 */
export function tailFalloff(distance:number,reach:number,halfDistance:number){
 if(reach<=0||distance>=reach)return 0;
 const ratio=distance/reach,near=1+(Math.SQRT2-1)*distance/halfDistance;
 const taper=1-ratio*ratio;
 return (taper/near)**2;
}
export const tailFalloffGLSL=`
 float tailFalloff(float distancePx,float reach,float halfDistance){
  if(reach<=0.0||distancePx>=reach)return 0.0;
  float ratio=distancePx/reach;
  float near=1.0+(sqrt(2.0)-1.0)*distancePx/halfDistance;
  float taper=(1.0-ratio*ratio)/near;
  return taper*taper;
 }
`;
