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
export function dotProfile(size,spread){
 const half=(size-1)/2,field=new Float32Array(size*size);field[half*size+half]=1;
 if(spread<=0)return field;
 // Spread = broadest Gaussian sigma in pixels. All relative widths and
 // weights are inherited from the reference, not fitted to the screenshot.
 for(let k=0;k<5;k++){
  const sigma=spread*sigmas[k]/sigmas[4],q=Math.SQRT1_2/sigma;
  const weights=Float64Array.from({length:half+1},(_,x)=>.5*(erf((x+.5)*q)-erf((x-.5)*q)));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)field[y*size+x]+=3*factors[k]*weights[Math.abs(x-half)]*weights[Math.abs(y-half)];
 }
 return field;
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
export function paintDot(field,color,stops,mode,output){
 const gain=2**stops,[r,g,b]=color.map(v=>linear(v/255));
 for(let i=0;i<field.length;i++){
  const v=field[i]*gain,c=response(r*v,g*v,b*v,mode),j=4*i;
  output[j]=255*srgb(c[0]);output[j+1]=255*srgb(c[1]);output[j+2]=255*srgb(c[2]);output[j+3]=255;
 }
 return output;
}
export function mountDotLab(root){
 root.innerHTML='<div class="controls"><label>Source color <input id="dotColor" type="color" value="#0066ff"></label><label>Intensity (stops) <input id="dotIntensity" type="range" min="-4" max="18" step=".1" value="7"><output></output></label><label>Spread (px σ) <input id="dotSpread" type="range" min="0" max="180" step="1" value="80"><output></output></label><label>Display response <select id="dotResponse"><option value="pure">Pure RGB / fixed shoulder</option><option value="neutral">Khronos Neutral / hot white core</option></select></label></div><div id="dotStatus" role="status"></div><canvas id="dotView" width="513" height="513"></canvas><p style="color:#a6afbf">One point emitter on black. Intensity is HDR radiance in photographic stops; spread is the broadest Gaussian width. No text, no neighboring emitters, no radial white paint.</p>';
 const by=id=>root.querySelector('#'+id),canvas=by('dotView'),ctx=canvas.getContext('2d',{alpha:false}),out=ctx.createImageData(canvas.width,canvas.height);let lastSpread=-1,field,scheduled=false,builds=0;
 function render(){scheduled=false;const begin=performance.now(),spread=+by('dotSpread').value,stops=+by('dotIntensity').value,mode=by('dotResponse').value;
  by('dotIntensity').nextElementSibling.value=stops;by('dotSpread').nextElementSibling.value=spread;
  if(spread!==lastSpread){field=dotProfile(canvas.width,spread);lastSpread=spread;builds++;}
  const hex=by('dotColor').value,color=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));paintDot(field,color,stops,mode,out.data);ctx.putImageData(out,0,0);
  by('dotStatus').textContent=`${(performance.now()-begin).toFixed(1)} ms · ${Math.round(2**stops*100)/100}× radiance · Kernel builds ${builds}`;
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(render);}}
 for(const id of ['dotColor','dotIntensity','dotSpread','dotResponse'])by(id).addEventListener('input',schedule);
 render();return {render};
}
