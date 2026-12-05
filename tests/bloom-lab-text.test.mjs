import test from 'node:test';
import assert from 'node:assert/strict';
import {dotProfile,paintDots} from '../src/scene/bloomLabDot.mjs';
import {makeTextKernel,packTextSource,scatterText,createTextConvolver,composeText,paintTextReference} from '../src/scene/bloomLabTextMath.mjs';
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const fixture=(w,h,sites)=>{
 const raw=new Uint8ClampedArray(w*h*4),mask=new Float32Array(w*h);
 for(let i=0;i<mask.length;i++)raw.set([0,255,0,255],i*4);
 for(const {x,y,color,coverage=1} of sites){const i=y*w+x;raw.set([...color,255],i*4);mask[i]=coverage;}
 return {raw,mask};
};
test('text kernel is the same sampled point profile as the preserved dot lab',()=>{
 const size=65,half=32;
 for(const spread of [0,1,8,17,30])for(const bias of [-1,-.5,0,.5,1]){
  const original=dotProfile(size,spread,bias),{radius:r,values}=makeTextKernel(spread,bias),n=2*r+1;
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)assert.equal(values[(y+r)*n+x+r],original[(y+half)*size+x+half]);
 }
});
test('FFT equals literal weighted dot accumulation; cached fields survive slider-only changes',()=>{
 const w=43,h=35,sites=[{x:0,y:0,color:[0,0,255]},{x:12,y:14,color:[255,255,0],coverage:.5},{x:42,y:34,color:[255,0,0]}],{raw,mask}=fixture(w,h,sites);
 const source=packTextSource(raw,mask),uniformSource=packTextSource(raw,mask,true),engine=createTextConvolver();
 for(const spread of [0,2,10,17,30])for(const bias of [-1,0,1]){
  const kernel=makeTextKernel(spread,bias),job={sourceKey:'source',source,uniformSource,w,h,kernel,kernelKey:spread+':'+bias,needUniform:true};
  const result=engine.compute(job),a=scatterText(source,w,h,kernel),b=scatterText(uniformSource,w,h,kernel);
  for(let i=0;i<a.length;i++){near(result.field[i],a[i]);near(result.uniformField[i],b[i]);}
  const builds=engine.builds;assert.equal(engine.compute(job).field,result.field);assert.equal(engine.builds,builds);
 }
});
test('reference dots exactly match original renderer, including overlap and inverted distribution',()=>{
 const size=65,dots=[{x:21,y:30,color:[0,102,255]},{x:37,y:30,color:[255,255,0]}];
 for(const spread of [0,8,17,30])for(const bias of [-1,0,1])for(const highlight of [0,.5,1]){
  const settings={stops:3,uniform:0,highlight,spread},kernel=makeTextKernel(spread,bias);
  const a=paintDots(dotProfile(size,spread,bias),dots,3,highlight,new Uint8ClampedArray(size*size*4),spread);
  const b=paintTextReference(kernel,dots,size,settings,new Uint8ClampedArray(a.length));
  assert.deepEqual(a,b);
 }
});
test('raw text emission equals sampled reference dots even with fractional coverage and uniform gain',()=>{
 const size=65,sites=[{x:21,y:30,color:[0,102,255],coverage:.5},{x:37,y:30,color:[255,255,0]},{x:1,y:2,color:[0,0,0]}],{raw,mask}=fixture(size,size,sites);
 const source=packTextSource(raw,mask),u=packTextSource(raw,mask,true);
 for(const spread of [0,3,15])for(const bias of [-1,0,1]){
  const kernel=makeTextKernel(spread,bias),field=scatterText(source,size,size,kernel),uniformField=scatterText(u,size,size,kernel);
  const s={stops:2,uniform:1.5,highlight:.7,spread,background:0,sharp:false};
  const a=composeText(raw,mask,field,uniformField,s,new Uint8ClampedArray(size*size*4));
  const b=paintTextReference(kernel,sites,size,s,new Uint8ClampedArray(a.length));
  assert.deepEqual(a,b);
 }
});
test('sharp ink preserves local color at full coverage; outside remains identical to pure emission',()=>{
 const size=65,sites=[{x:32,y:32,color:[0,0,255]},{x:33,y:32,color:[255,0,0]}],{raw,mask}=fixture(size,size,sites);
 const spread=15,kernel=makeTextKernel(spread,0),field=scatterText(packTextSource(raw,mask),size,size,kernel);
 const s={stops:2,highlight:0,spread,background:0,uniform:0,sharp:true};
 const a=composeText(raw,mask,field,null,s,new Uint8ClampedArray(size*size*4)),b=composeText(raw,mask,field,null,{...s,sharp:false},new Uint8ClampedArray(a.length));
 const i=(32*size+32)*4;
 assert.equal(a[i],0);assert.ok(b[i]>0);
 for(let p=0;p<mask.length;p++)if(mask[p]===0)assert.deepEqual(a.slice(4*p,4*p+4),b.slice(4*p,4*p+4));
});
