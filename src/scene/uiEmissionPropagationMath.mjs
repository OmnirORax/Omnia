// AC uses the lab's actual sampled kernel and RGB packing. A tile contains
// a full radius of source context on all sides; only its uncontaminated
// interior is copied out of the circular FFT. This bounds scratch memory.
import {dotProfile,boundedRadiance} from './bloomLabDot.mjs';
/** The direct trail uses the canonical radial falloff without source accumulation. */
export function acTrailProfile(distribution,samples){return Float32Array.from({length:samples},(_,i)=>boundedRadiance(i/(samples-1),distribution));}
import {preparePropagation,radialField} from './bloomLabMath.mjs';
import {textKernelSpectrum,packTextSource,packCappedTextSource} from './bloomLabTextMath.mjs';
export function acKernel(spread,distribution,ratio,kind){
 const s=spread*ratio,r=s>0?Math.ceil(s+Math.SQRT1_2):0;
 const values=dotProfile(2*r+1,s,distribution);
 const divisor=kind==='color'?values.reduce((a,b)=>a+b,0):s>0?ratio*ratio:1;
 if(divisor!==1&&divisor>0)for(let i=0;i<values.length;i++)values[i]/=divisor;
 return {radius:r,values};
}
// Full glyph coverage is the upper bound on the convolution at a point.
let massSpread,massDistribution,massValue;
export function acCoverageMass(spread,distribution){
 if(spread!==massSpread||distribution!==massDistribution||massValue===undefined){
  massValue=acKernel(spread,distribution,1,'coverage').values.reduce((sum,v)=>sum+v,0);
  massSpread=spread;massDistribution=distribution;
 }
 return massValue;
}
// A pointwise ceiling alone leaves sparse glyphs free to intensify until
// they reach full-coverage mass. Constrain the kernel's total budget too.
export function acTextAccumulationScale(spread,distribution,limit){
 if(limit==null)return 1;
 const mass=acCoverageMass(spread,distribution);
 return mass>0?Math.min(1,limit/mass):1;
}
export function acBake(raw,w,h,kind,ratio,settings){
 const kernel=acKernel(settings.spread,settings.distribution,ratio,kind),r=kernel.radius;
 const field=new Float32Array(w*h*3),uniformField=kind!=='coverage'&&!settings.cap?new Float32Array(field.length):null;
 // Carry joint glyph mass in the unused imaginary component of the blue FFT.
 const coverageField=kind==='joint'?new Float32Array(w*h):null;
 const block=Math.max(512,2**Math.ceil(Math.log2(2*r+128))),core=block-2*r;
 for(let y=0;y<h;y+=core)for(let x=0;x<w;x+=core){
  const cw=Math.min(core,w-x),ch=Math.min(core,h-y),tw=cw+2*r,th=ch+2*r;
  const pixels=new Uint8ClampedArray(tw*th*4),mask=new Float32Array(tw*th);
  let occupied=false;
  for(let j=0;j<th;j++)for(let i=0;i<tw;i++){
   let sx=x+i-r,sy=y+j-r;
   if(kind==='color'){sx=Math.max(0,Math.min(w-1,sx));sy=Math.max(0,Math.min(h-1,sy));}
   else if(sx<0||sy<0||sx>=w||sy>=h)continue;
   const a=4*(sy*w+sx),b=j*tw+i,k=4*b,coverage=kind==='color'?1:raw[a+3]/255;
   if(!coverage)continue;
   occupied=true;mask[b]=coverage;
   if(kind==='coverage')pixels[k]=pixels[k+1]=pixels[k+2]=255;
   else{pixels[k]=raw[a];pixels[k+1]=raw[a+1];pixels[k+2]=raw[a+2];}
  }
  if(!occupied)continue;
  const source=kind!=='coverage'&&settings.cap?packCappedTextSource(pixels,mask,settings):packTextSource(pixels,mask);
  let spectrum;
  const mass=coverageField?new Float32Array(tw*th):null;
  function propagate(src,auxiliary){
   if(!r){if(auxiliary)auxiliary.set(mask);return src;}
   const p=preparePropagation(src,tw,th,!!auxiliary,0,auxiliary?mask:undefined);
   spectrum??=textKernelSpectrum(kernel,p,tw,th);
   return radialField(src,tw,th,1,p,spectrum,auxiliary);
  }
  const main=propagate(source,mass),unit=uniformField?propagate(packTextSource(pixels,mask,true)):null;
  for(let j=0;j<ch;j++){
   const from=3*((j+r)*tw+r),to=3*((y+j)*w+x);
   field.set(main.subarray(from,from+cw*3),to);
   if(unit)uniformField.set(unit.subarray(from,from+cw*3),to);
   if(mass)coverageField.set(mass.subarray(from/3,from/3+cw),to/3);
  }
 }
 return {field,uniformField,coverageField};
}
