import {boundedRadiance,dotProfile} from './bloomLabDot.mjs';
// Approximate the radial kernel as nested area averages. Differences of
// annular means allow increasing as well as decreasing radial profiles.
// The last mip is derived from spread; unused shader slots have zero weight.
export const V3_PREVIEW_LEVELS=12;
export function v3PreviewProfile(spread,bias,ratio){
 const out=[];
 if(!(spread>0)){out.push({radius:0,weight:1});return out;}
 const edge=spread*ratio,base=Math.sqrt(1/Math.PI),shells=[];
 let inner=0;
 for(let i=0;i<V3_PREVIEW_LEVELS&&inner<edge;i++){
  const radius=i===V3_PREVIEW_LEVELS-1?edge:Math.min(edge,base*2**i);
  const a=inner*inner,b=radius*radius;
  let mean=0;
  // Equal-area midpoint quadrature: no expensive per-pixel kernel generation.
  for(let j=0;j<8;j++)mean+=boundedRadiance(Math.sqrt(a+(b-a)*(j+.5)/8)/edge,bias)/8;
  shells.push({radius,mean,area:Math.PI*b/(ratio*ratio)});inner=radius;
 }
 for(let i=0;i<shells.length;i++){
  const {radius,mean,area}=shells[i];
  out.push({radius,weight:area*(mean-(shells[i+1]?.mean??0))});
 }
 // At subpixel radii quadrature over a tiny disk is not the same as
 // the lab's discrete pixel footprint. Match its mass with a tiny kernel.
 if(edge<=4){
  const r=Math.ceil(edge+Math.SQRT1_2);
  const exact=dotProfile(2*r+1,edge,bias).reduce((a,b)=>a+b,0)/(ratio*ratio);
  const estimated=out.reduce((a,b)=>a+b.weight,0);
  if(estimated>0)for(const level of out)level.weight*=exact/estimated;
  else if(exact>0)out.push({radius:0,weight:exact});
 }
 return out;
}
