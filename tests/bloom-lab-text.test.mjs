import test from 'node:test';
import assert from 'node:assert/strict';
import {dotProfile,paintDots,linear,srgb,response} from '../src/scene/bloomLabDot.mjs';
import {makeTextKernel,makeDiskKernel,diskCoverage,packTextSource,scatterText,createTextConvolver,composeText,paintTextReference,previewSource,previewKernel,expandPreview,cappedRadiance,sourcePeaks,cappedSourceSignature,packCappedTextSource} from '../src/scene/bloomLabTextMath.mjs';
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

test('preview reduction conserves source energy and kernel DC gain at odd cell scale',()=>{
 const w=17,h=13,source=new Float64Array(w*h*3);
 for(let i=0;i<source.length;i++)source[i]=(i%13)/13;
 const reduced=previewSource(source,w,h,3);
 for(let c=0;c<3;c++){
  let a=0,b=0;for(let i=c;i<source.length;i+=3)a+=source[i];for(let i=c;i<reduced.source.length;i+=3)b+=reduced.source[i];
  near(a,b,1e-10);
 }
 for(const bias of [-1,0,1]){
  const k=makeTextKernel(17,bias),p=previewKernel(k,3);
  near(k.values.reduce((a,b)=>a+b,0),9*p.values.reduce((a,b)=>a+b,0),1e-9);
  const n=2*p.radius+1;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)near(p.values[y*n+x],p.values[(n-1-y)*n+n-1-x],1e-12);
 }
 const flat=new Float64Array(reduced.source.length).fill(.25);
 const expanded=expandPreview(flat,reduced.w,reduced.h,w,h,3);
 assert.equal(expanded.length,source.length);assert.ok(expanded.every(v=>v===.25));
});

test('locked opaque ink is exactly the original RGB for every emission setting, even with arbitrary intense overlapping glow',()=>{
 const size=9,sites=[{x:2,y:2,color:[12,96,201]},{x:3,y:2,color:[0,0,0]},{x:4,y:2,color:[255,244,22]},{x:5,y:2,color:[222,222,222]}],{raw,mask}=fixture(size,size,sites);
 const out=new Uint8ClampedArray(raw.length),field=new Float64Array(mask.length*3),u=new Float64Array(field.length);
 for(let i=0;i<field.length;i++){field[i]=(i%7)*1e5;u[i]=(i%11)*1e6;}
 for(const stops of [-4,0,3,18])for(const uniform of [0,8])for(const highlight of [0,.5,1])for(const spread of [0,1,180])for(const background of [0,1]){
  const settings={stops,uniform,highlight,spread,background,sharp:true,coreLock:true};
  composeText(raw,mask,field,u,settings,out);
  for(const {x,y,color} of sites){const j=4*(y*size+x);assert.deepEqual(out.slice(j,j+4),new Uint8ClampedArray([...color,255]));}
 }
});
test('locked antialiased ink covers only its original fraction; halo stays unchanged outside',()=>{
 const size=5,sites=[{x:2,y:2,color:[0,0,255],coverage:.25},{x:3,y:2,color:[0,0,255],coverage:1}],{raw,mask}=fixture(size,size,sites);
 const field=new Float64Array(mask.length*3);for(let i=0;i<field.length;i+=3)field[i]=4;
 const settings={stops:2,uniform:0,highlight:.5,spread:20,background:0,sharp:true,coreLock:true};
 const locked=composeText(raw,mask,field,null,settings,new Uint8ClampedArray(raw.length));
 const pure=composeText(raw,mask,field,null,{...settings,sharp:false},new Uint8ClampedArray(raw.length));
 const old=composeText(raw,mask,field,null,{...settings,coreLock:false},new Uint8ClampedArray(raw.length));
 const edge=4*(2*size+2),core=4*(2*size+3);
 const halo=response(16,0,0,.5),expected=new Uint8ClampedArray([...halo.map((v,c)=>255*srgb(.75*v+.25*(c===2?1:0))),255]);
 assert.deepEqual(locked.slice(edge,edge+4),expected);
 assert.deepEqual(locked.slice(core,core+4),new Uint8ClampedArray([0,0,255,255]));
 assert.ok(old[core]>0);
 for(let p=0;p<mask.length;p++)if(mask[p]===0)assert.deepEqual(locked.slice(4*p,4*p+4),pure.slice(4*p,4*p+4));
});

test('source cap stops at first full channel without changing RGB proportions or suppressing darker sources',()=>{
 const full=[1,.25,.1],dim=[.1,.025,.01];
 for(const gain of [1,2,8,2**18])for(const u of [0,.5,8]){
  assert.deepEqual(cappedRadiance(...full,gain,u),full);
  const c=cappedRadiance(...dim,gain,u);
  near(c[0],Math.min(1,.1*gain+u));near(c[1]/c[0],.25);near(c[2]/c[0],.1);
 }
 assert.deepEqual(cappedRadiance(0,0,0,100,0),[0,0,0]);
 assert.deepEqual(cappedRadiance(0,0,0,100,8),[1,1,1]);
 assert.deepEqual(cappedRadiance(...full,.5,0),[.5,.125,.05]);
});
test('cap is applied before coverage and overlapping emission; capped text and dots match',()=>{
 const size=65,sites=[{x:21,y:30,color:[0,102,255],coverage:.5},{x:25,y:30,color:[128,64,0]},{x:23,y:32,color:[0,0,0]}],{raw,mask}=fixture(size,size,sites);
 const peaks=sourcePeaks(raw,mask),spread=15;
 for(const bias of [-1,0,1])for(const stops of [-4,0,3,18])for(const uniform of [0,2])for(const highlight of [0,1]){
  const s={stops,uniform,highlight,spread,background:0,sharp:false,cap:true};
  const source=packCappedTextSource(raw,mask,s),kernel=makeTextKernel(spread,bias),field=scatterText(source,size,size,kernel);
  const a=composeText(raw,mask,field,null,s,new Uint8ClampedArray(raw.length)),b=paintTextReference(kernel,sites,size,s,new Uint8ClampedArray(raw.length));
  assert.deepEqual(a,b);assert.ok(source.every(v=>v>=0&&v<=1));
 }
 assert.equal(cappedSourceSignature(peaks,{stops:8,uniform:0}),cappedSourceSignature(peaks,{stops:18,uniform:0}));
 assert.ok(cappedSourceSignature(peaks,{stops:0,uniform:0})!==cappedSourceSignature(peaks,{stops:1,uniform:0}));
 const s={stops:18,uniform:0,cap:true,spread,highlight:0,sharp:false};
 const source=packCappedTextSource(raw,mask,s);
 assert.equal(source[3*(30*size+21)+2],.5);
});

test('20px disk geometry uses real coverage, not increased spread or gain',()=>{
 const disk=diskCoverage(20),n=2*disk.radius+1;
 near(disk.values.reduce((a,b)=>a+b,0),Math.PI*100,1);
 assert.equal(disk.values[disk.radius*n+disk.radius],1);
 assert.equal(disk.values[0],0);
 const point=makeTextKernel(0,-1),bare=makeDiskKernel(point,20);
 for(let i=0;i<disk.values.length;i++)near(bare.values[i],disk.values[i],1e-12);
 assert.equal(makeDiskKernel(point,1),point);
});
test('cached disk emission equals literal sum of its covered source pixels',()=>{
 const size=65,half=32,disk=diskCoverage(20),s=disk.radius,n=2*s+1,source=new Float64Array(size*size*3);
 for(let y=-s;y<=s;y++)for(let x=-s;x<=s;x++)source[3*((half+y)*size+half+x)]=disk.values[(y+s)*n+x+s];
 for(const bias of [-1,0,1]){
  const kernel=makeTextKernel(15,bias),expanded=makeDiskKernel(kernel,20),r=expanded.radius,N=2*r+1,field=scatterText(source,size,size,kernel);
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)near(expanded.values[(y+r)*N+x+r],field[3*((half+y)*size+half+x)],1e-9);
  near(expanded.values.reduce((a,b)=>a+b,0),kernel.values.reduce((a,b)=>a+b,0)*disk.values.reduce((a,b)=>a+b,0),1e-6);
 }
});
