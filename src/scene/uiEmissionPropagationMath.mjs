// V3 uses the lab's actual sampled kernel and RGB packing. A tile contains
// a full radius of source context on all sides; only its uncontaminated
// interior is copied out of the circular FFT. This bounds scratch memory.
import {dotProfile,linear} from './bloomLabDot.mjs';
import {preparePropagation,radialField} from './bloomLabMath.mjs';
import {textKernelSpectrum,packTextSource,packCappedTextSource} from './bloomLabTextMath.mjs';
export function v3Kernel(spread,distribution,ratio,kind){
 const s=spread*ratio,r=s>0?Math.ceil(s+Math.SQRT1_2):0;
 const values=dotProfile(2*r+1,s,distribution);
 const divisor=kind==='color'?values.reduce((a,b)=>a+b,0):s>0?ratio*ratio:1;
 if(divisor!==1&&divisor>0)for(let i=0;i<values.length;i++)values[i]/=divisor;
 return {radius:r,values};
}
export function v3Bake(raw,w,h,kind,ratio,settings){
 const kernel=v3Kernel(settings.spread,settings.distribution,ratio,kind),r=kernel.radius;
 const field=new Float32Array(w*h*3),uniformField=kind!=='coverage'&&!settings.cap?new Float32Array(field.length):null;
 const block=Math.max(512,2**Math.ceil(Math.log2(2*r+128))),core=block-2*r;
 let minByte=Infinity;
 const cappedSettings={...settings,stops:Math.log2(settings.gain??2**settings.stops)};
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
   const peak=Math.max(raw[a],raw[a+1],raw[a+2]);if(peak>0&&peak<minByte)minByte=peak;
   if(kind==='coverage')pixels[k]=pixels[k+1]=pixels[k+2]=255;
   else{pixels[k]=raw[a];pixels[k+1]=raw[a+1];pixels[k+2]=raw[a+2];}
  }
  if(!occupied)continue;
  const source=kind!=='coverage'&&settings.cap?packCappedTextSource(pixels,mask,cappedSettings):packTextSource(pixels,mask);
  let spectrum;
  function propagate(src){
   if(!r)return src;
   const p=preparePropagation(src,tw,th,false,0);
   spectrum??=textKernelSpectrum(kernel,p,tw,th);
   return radialField(src,tw,th,1,p,spectrum);
  }
  const main=propagate(source),unit=uniformField?propagate(packTextSource(pixels,mask,true)):null;
  for(let j=0;j<ch;j++){
   const from=3*((j+r)*tw+r),to=3*((y+j)*w+x);
   field.set(main.subarray(from,from+cw*3),to);
   if(unit)uniformField.set(unit.subarray(from,from+cw*3),to);
  }
 }
 // Ignore numerical FFT dust at a scale derived from the kernel's
 // total weight and the number of butterfly stages. No display salience
 // threshold is applied to actual source bytes.
 const roundoff=kernel.values.reduce((a,b)=>a+b,0)*Number.EPSILON*8*Math.log2(block);
 let minRadiance=Infinity,maxRadiance=0,maxUniform=0;
 for(let i=0;i<field.length;i+=3){
  const peak=Math.max(field[i],field[i+1],field[i+2]);
  if(peak>roundoff&&peak<minRadiance)minRadiance=peak;
  if(peak>maxRadiance)maxRadiance=peak;
  if(uniformField)maxUniform=Math.max(maxUniform,uniformField[i],uniformField[i+1],uniformField[i+2]);
 }
 return {field,uniformField,stats:{minSource:Number.isFinite(minByte)?linear(minByte/255):0,
  minRadiance:Number.isFinite(minRadiance)?minRadiance:0,maxRadiance,maxUniform}};
}
