// Single point-source benchmark. Continuous Gaussian approximation to the
// five-level Three.js UnrealBloomPass; variance adds across consecutive mips.
// Source: https://github.com/mrdoob/three.js/blob/dev/examples/jsm/postprocessing/UnrealBloomPass.js
// This is not a pixel-exact port of the GPU pass (no downsample or truncation).
const factors=[1,.8,.6,.4,.2];
const sigmas=[];let variance=0;
for(let i=0;i<5;i++){variance+=((6+4*i)/3*2**(i+1))**2;sigmas.push(Math.sqrt(variance));}
export function srgb(v){return v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;}
export function linear(v){return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}
// Integrate each Gaussian over the actual pixel footprint. erf approximation
// (Abramowitz & Stegun 7.1.26), max absolute error ~1.5e-7.
function erf(x){const sign=Math.sign(x),a=Math.abs(x),t=1/(1+.3275911*a);return sign*(1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-.284496736)*t+.254829592)*t*Math.exp(-a*a));}
// Every distribution uses the same finite circular aperture. Retain the
// reference Gaussian width ratios, but restrict and normalize each lobe
// to the same radius used by the flat and outward profiles.
function referenceProfile(size,spread){
 const half=(size-1)/2,field=new Float32Array(size*size);field[half*size+half]=1;
 if(spread<=0)return field;
 const extent=Math.min(half,Math.ceil(spread+Math.SQRT1_2)),r2=spread*spread;
 for(let k=0;k<5;k++){
  const sigma=spread*sigmas[k]/sigmas[4],q=Math.SQRT1_2/sigma,v2=2*sigma*sigma;
  const amplitude=3*factors[k]/(-Math.expm1(-r2/v2));
  const weights=Float64Array.from({length:extent+1},(_,x)=>Math.max(0,.5*(erf((x+.5)*q)-erf((x-.5)*q))));
  for(let y=-extent;y<=extent;y++)for(let x=-extent;x<=extent;x++){
   const r=Math.hypot(x,y);
   if(r>spread+Math.SQRT1_2)continue;
   let mass;
   if(r<=spread-Math.SQRT1_2)mass=weights[Math.abs(x)]*weights[Math.abs(y)];
   else{
    mass=0;
    for(let j=0;j<4;j++)for(let i=0;i<4;i++){
     const u=x+quadratureX[i],v=y+quadratureX[j],d2=u*u+v*v;
     if(d2<=r2)mass+=quadratureW[i]*quadratureW[j]*Math.exp(-d2/v2)/(Math.PI*v2);
    }
   }
   field[(y+half)*size+x+half]+=amplitude*mass;
  }
 }
 return field;
}
// Independent intensity distribution on a common circular aperture.
// All three profiles have the same integrated power (up to pixel quadrature)
// on an unclipped image, 1 + 3*sum(factors). Spread is always the radius.
const power=1+3*factors.reduce((a,b)=>a+b,0);
const quadratureX=[-.4305681557970263,-.1699905217924281,.1699905217924281,.4305681557970263];
const quadratureW=[.1739274225687269,.3260725774312731,.3260725774312731,.1739274225687269];
export function aperturePixel(x,y,spread,outward){
 const r=Math.hypot(x,y),edge=Math.SQRT1_2,s2=spread*spread,flat=power/(Math.PI*s2);
 if(r>spread+edge)return 0;
 if(r<=spread-edge)return outward?2*flat*(x*x+y*y+1/6)/s2:flat;
 // Only pixels crossing the aperture edge require quadrature.
 let sum=0;
 for(let j=0;j<4;j++)for(let i=0;i<4;i++){
  const u=x+quadratureX[i],v=y+quadratureX[j],d2=u*u+v*v;
  if(d2<=s2)sum+=quadratureW[i]*quadratureW[j]*(outward?2*d2/s2:1);
 }
 return flat*sum;
}
export function dotProfile(size,spread,bias=-1){
 if(spread<=0||bias===-1)return referenceProfile(size,spread);
 const half=(size-1)/2,field=bias<0?referenceProfile(size,spread):new Float32Array(size*size);
 const flatWeight=1-Math.abs(bias),otherWeight=Math.abs(bias);
 // The signed control interpolates in linear radiance, not display RGB.
 const extent=Math.min(half,Math.ceil(spread+Math.SQRT1_2));
 if(bias<0)for(let i=0;i<field.length;i++)field[i]*=otherWeight;
 for(let y=-extent;y<=extent;y++)for(let x=-extent;x<=extent;x++){
  const j=(y+half)*size+x+half;
  if(flatWeight)field[j]+=flatWeight*aperturePixel(x,y,spread,false);
  if(bias>0)field[j]+=otherWeight*aperturePixel(x,y,spread,true);
 }
 return field;
}
// A configurable source can contain both a colored and a broadband beam.
// Complementary optical transmission profiles allocate the reference peak
// radiance between those components. The result is a sum in linear HDR,
// before display mapping; no post-display paint or hue correction.
// This is a shaped two-component emission model, not passive scattering.
export function spectralRetention(distance,spread,bias){
 if(!bias||spread<=0)return 1;
 const t=Math.min(1,distance/spread);
 return 1-Math.abs(bias)*(bias>0?1-t:t);
}
// Fixed Khronos highlight shoulder, with or without the neutralization stage.
// https://github.com/KhronosGroup/ToneMapping/blob/main/PBR_Neutral/pbrNeutral.glsl
// Pure mode omits the diffuse-material black offset and neutralization so
// RGB ratios survive. Neither mode moves the exposure white with intensity.
export function response(r,g,b,mode){
 if(mode==='neutral'){
  const x=Math.min(r,g,b),offset=x<.08?x-6.25*x*x:.04;r-=offset;g-=offset;b-=offset;
 }
 const p=Math.max(r,g,b);if(p<.76)return [r,g,b];
 const d=.24,n=1-d*d/(p+d-.76),f=n/p;
 r*=f;g*=f;b*=f;
 if(mode==='neutral'){const a=1-1/(1+.15*(p-n));r+=(n-r)*a;g+=(n-g)*a;b+=(n-b)*a;}
 return [r,g,b];
}
export function paintDot(field,color,stops,mode,output,spread=0,saturationBias=0){
 const gain=2**stops,[r,g,b]=color.map(v=>linear(v/255)),peak=Math.max(r,g,b),size=Math.sqrt(field.length),half=(size-1)/2;
 for(let i=0;i<field.length;i++){
  const v=field[i]*gain,retain=saturationBias&&spread>0?spectralRetention(Math.hypot(i%size-half,Math.floor(i/size)-half),spread,saturationBias):1;
  const neutral=peak*(1-retain),c=response((r*retain+neutral)*v,(g*retain+neutral)*v,(b*retain+neutral)*v,mode),j=4*i;
  output[j]=255*srgb(c[0]);output[j+1]=255*srgb(c[1]);output[j+2]=255*srgb(c[2]);output[j+3]=255;
 }
 return output;
}
export function mountDotLab(root){
 root.innerHTML='<div class="controls"><label>Source color <input id="dotColor" type="color" value="#0066ff"></label><label>Intensity (stops) <input id="dotIntensity" type="range" min="-4" max="18" step=".1" value="7"><output></output></label><label>Spread (px) <input id="dotSpread" type="range" min="0" max="180" step="1" value="80"><output></output></label><label title="−1: reference core-dominant bloom · 0: flat aperture · +1: outward-rising aperture">Intensity distribution <input id="dotIntensityDistribution" type="range" min="-1" max="1" step=".05" value="-1"><output></output></label><label title="−1: core purer · 0: inherited spectrum · +1: core whiter">Saturation distribution <input id="dotSaturationDistribution" type="range" min="-1" max="1" step=".05" value="0"><output></output></label><label>Display response <select id="dotResponse"><option value="pure">Pure RGB / fixed shoulder</option><option value="neutral">Khronos Neutral / hot white core</option></select></label></div><div id="dotStatus" role="status"></div><canvas id="dotView" width="513" height="513"></canvas><p style="color:#a6afbf">One point emitter on black. Intensity is HDR radiance in photographic stops; spread is the shared circular radius for every distribution. Saturation distribution shapes the relative colored and broadband light before the display response. Use Pure RGB to isolate these controls from highlight neutralization. No text or neighboring emitters.</p>';
 const by=id=>root.querySelector('#'+id),canvas=by('dotView'),ctx=canvas.getContext('2d',{alpha:false}),out=ctx.createImageData(canvas.width,canvas.height);let lastSpread=-1,lastBias,field,scheduled=false,builds=0;
 function render(){scheduled=false;const begin=performance.now(),spread=+by('dotSpread').value,stops=+by('dotIntensity').value,mode=by('dotResponse').value,bias=+by('dotIntensityDistribution').value,saturationBias=+by('dotSaturationDistribution').value;
  by('dotIntensity').nextElementSibling.value=stops;by('dotSpread').nextElementSibling.value=spread;
  by('dotIntensityDistribution').nextElementSibling.value=bias;by('dotSaturationDistribution').nextElementSibling.value=saturationBias;
  if(spread!==lastSpread||bias!==lastBias){field=dotProfile(canvas.width,spread,bias);lastSpread=spread;lastBias=bias;builds++;}
  const hex=by('dotColor').value,color=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));paintDot(field,color,stops,mode,out.data,spread,saturationBias);ctx.putImageData(out,0,0);
  by('dotStatus').textContent=`${(performance.now()-begin).toFixed(1)} ms · ${Math.round(2**stops*100)/100}× radiance · Kernel builds ${builds}`;
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(render);}}
 for(const id of ['dotColor','dotIntensity','dotSpread','dotResponse','dotIntensityDistribution','dotSaturationDistribution'])by(id).addEventListener('input',schedule);
 render();return {render};
}
