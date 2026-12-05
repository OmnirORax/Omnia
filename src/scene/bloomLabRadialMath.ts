/** One radial Gaussian, sampled on the pixel grid. At the nominal spread
 * the axial weight is one 8-bit code step relative to its central weight.
 * The separable truncation omits negligible tails outside that square.
 * Normalizing the discrete integral conserves emitted energy as spread changes.
 */
export function radialWeight(distance:number,spread:number){
 if(spread<=0)return distance===0?1:0;
 return Math.exp(-Math.log(255)*(distance/spread)**2);
}
export function radialKernel(spread:number){
 const radius=Math.max(0,Math.floor(spread));
 const weights=Array.from({length:radius+1},(_,i)=>radialWeight(i,spread));
 const mass=weights[0]+2*weights.slice(1).reduce((a,b)=>a+b,0);
 return weights.map(w=>w/mass);
}
export function limitRadiance(rgb:readonly number[]){
 const p=Math.max(...rgb);
 return rgb.map(v=>v/(1+p));
}
export function equalPeak(rgb:readonly number[]){
 const p=Math.max(...rgb);
 return p>0?rgb.map(v=>v/p):rgb.map(()=>1);
}
/** Artistic scalar response, shared by source and halo. */
export function peakResponse(power:number,encoded:boolean){
 const p=Math.max(0,power),v=p/(1+p);
 return encoded?(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055):v;
}
export function displayedEmission(rgb:readonly number[],power:number,encoded:boolean){
 return equalPeak(rgb).map(v=>v*peakResponse(power,encoded));
}
export function displayedCore(rgb:readonly number[],intensity:number,encoded:boolean){
 return equalPeak(rgb).map(v=>v*Math.max(Math.max(...rgb),peakResponse(intensity,encoded)));
}
export const radialMathGLSL=`
 float peak(vec3 c){return max(c.r,max(c.g,c.b));}
 vec3 equalPeak(vec3 c){float p=peak(c);return p>0.0?c/p:vec3(1.0);}
 vec3 limitRadiance(vec3 c){return c/(1.0+peak(c));}
 vec3 linearRGB(vec3 c){return mix(c/12.92,pow((c+0.055)/1.055,vec3(2.4)),greaterThan(c,vec3(0.04045)));}
 vec3 displayRGB(vec3 c){return mix(c*12.92,1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-0.055,greaterThan(c,vec3(0.0031308)));}
 float peakResponse(float power,bool encoded){float p=max(0.0,power);float v=p/(1.0+p);return encoded?displayRGB(vec3(v)).r:v;}
`;
