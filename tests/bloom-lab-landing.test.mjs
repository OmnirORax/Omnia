import test from 'node:test';
import assert from 'node:assert/strict';
import {toLinear,toDisplay,irradiance,pixelIrradiance,distributionProfile,saturationRetention,prepareDistributionKernels,distributionField,prepareKernel,preparePropagation,radialField,packEmitters,packUniformEmitters,displayScale,compose} from '../src/scene/bloomLabLanding.mjs';
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const fixture=(w,h,sites,colors)=>{
 const raw=new Uint8ClampedArray(w*h*4),mask=new Float32Array(w*h);
 for(let i=0;i<mask.length;i++)raw.set([0,255,0,255],i*4);
 sites.forEach((s,i)=>{mask[s]=1;raw.set([...colors[i],255],s*4);});
 return {w,h,raw,mask,emit:packEmitters(raw,mask)};
};
const rgb=(p,i)=>Array.from(p.slice(i*4,i*4+3));
const render=(f,settings)=>{const s={spread:80,intensity:8,background:0,saturation:100,...settings};return compose(f.raw,f.mask,radialField(f.emit,f.w,f.h,s.spread),s,new Uint8ClampedArray(f.raw.length),s.uniformIntensity?radialField(packUniformEmitters(f.raw,f.mask),f.w,f.h,s.spread):undefined);};
test('all optical components attenuate together; local to broad transition is continuous',()=>{
 for(const s of [1,2,20,50,80,160,240]){let prev=Infinity;for(let d=1;d<=480;d++){const v=irradiance(d,s);assert.ok(v>0&&v<prev);prev=v;}}
 for(const d of [1,10,40,120])for(const s of [1,20,50,80,160])assert.ok(irradiance(d,s+1)>irradiance(d,s));
 assert.ok(irradiance(2,1)/irradiance(1,1)<.15);
 assert.ok(irradiance(10,1)/irradiance(1,1)<.00001);
 assert.equal(irradiance(1,0),0);
});
test('FFT agrees with direct linear RGB convolution including boundaries',()=>{
 const w=11,h=7,f=fixture(w,h,[1,23,58],[[255,0,0],[0,255,0],[0,0,255]]),a=f.emit,p=preparePropagation(a,w,h);
 for(const s of [1,20,240]){const field=radialField(a,w,h,s,p);for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
  let v=0;for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)v+=a[3*(yy*w+xx)+c]*pixelIrradiance(x-xx,y-yy,s);
  near(field[3*(y*w+x)+c],v);
 }}
});
test('source radiance retains original relative brightness and black emits nothing',()=>{
 const f=fixture(9,1,[1,3,5],[[255,0,0],[64,0,0],[0,0,0]]);
 near(f.emit[9]/f.emit[3],toLinear(64/255));assert.equal(f.emit[15],0);
 const a=render(f,{spread:0,intensity:8});assert.ok(a[12]>64&&a[12]<255);assert.equal(a[20],0);
 for(const g of [1,3,5,9]){let last=-1;for(let i=0;i<=100;i++){const p=g*i/100,v=p*displayScale(p,g);assert.ok(v>last);last=v;}}
});
test('pure colors cannot turn milky and all primaries have identical reach',()=>{
 const colors=[[255,0,0],[0,255,0],[0,0,255]],frames=colors.map(c=>render(fixture(41,9,[184],[c]),{spread:240}));
 for(let i=0;i<369;i++){assert.equal(frames[0][4*i],frames[1][4*i+1]);assert.equal(frames[0][4*i],frames[2][4*i+2]);assert.equal(frames[0][4*i+1],0);assert.equal(frames[0][4*i+2],0);}
});
test('tight glow retains local color while wider spread mixes the actual contributors',()=>{
 const f=fixture(31,9,[137,141],[[255,0,0],[0,0,255]]),a=render(f,{spread:1}),b=render(f,{spread:80});
 assert.ok(a[138*4]>20&&a[138*4+2]<a[138*4]/5);assert.ok(b[138*4+2]>a[138*4+2]);
 assert.equal(b[139*4],b[139*4+2]);
 const n=rgb(render(fixture(31,9,[137,141],[[255,255,0],[0,0,255]]),{}),139);assert.ok(n[0]>0&&n[0]===n[1]&&n[1]===n[2]);
 const w=rgb(render(fixture(31,9,[137,141],[[255,255,255],[0,0,255]]),{}),139);assert.ok(w[2]>w[0]&&w[0]===w[1]&&w[0]>0);
 assert.ok(render(fixture(31,9,[137,141],[[255,0,0],[255,0,0]]),{})[139*4]>render(fixture(31,9,[137],[[255,0,0]]),{})[139*4]);
});
test('actual display reach grows through the upper spread range',()=>{
 const w=401,h=31,sites=[];for(let y=5;y<26;y++)for(let x=15;x<75;x++)if(x%10<4)sites.push(y*w+x);
 const f=fixture(w,h,sites,sites.map(()=>[0,255,0]));let prev=0;
 for(const spread of [20,50,80,160,240]){const p=render(f,{spread});let reach=0;for(let x=75;x<w;x++)if(p[(15*w+x)*4+1]>=16)reach=x;assert.ok(reach>prev,`${spread}: ${reach} <= ${prev}`);prev=reach;}
});
test('intensity strengthens the concentrated halo after the core is saturated',()=>{
 const f=fixture(101,9,[454],[[0,255,0]]);let last=-1;
 for(const intensity of [0,2,4,6,8]){const p=render(f,{intensity,spread:2});assert.equal(p[454*4+1],255);assert.ok(p[455*4+1]>last);last=p[455*4+1];assert.ok(p[458*4+1]<p[455*4+1]/2);}
 assert.equal(render(f,{spread:0})[455*4+1],0);
});
test('exact raw core at baseline, no off-ink emission, independent background and saturation',()=>{
 for(const x of [0,.02,.1,.5,1])near(toDisplay(toLinear(x)),x);
 const f=fixture(15,9,[67],[[56,207,98]]);assert.deepEqual(rgb(render(f,{intensity:0}),67),[56,207,98]);
 const p=rgb(render(f,{}),68);assert.ok(p[1]>p[2]&&p[2]>p[0]&&p[0]>0);
 const red=fixture(21,3,[31],[[255,0,0]]),r=render(red,{});assert.ok(r[32*4]>0&&r[32*4+1]===0&&r[32*4+2]===0);
 const n=render(red,{saturation:0});for(let i=0;i<n.length;i+=4)assert.ok(n[i]===n[i+1]&&n[i+1]===n[i+2]);
 assert.equal(render(red,{intensity:0,spread:0,background:.5})[1],128);
});

test('uniform emission adds equal peak radiance for dim and bright colors, including black',()=>{
 const f=fixture(9,1,[1,3,5,7],[[255,0,0],[64,0,0],[0,0,0],[56,207,98]]),u=packUniformEmitters(f.raw,f.mask);
 near(u[3],1);near(u[9],1);near(u[10],0);near(u[15],1);near(u[16],1);near(u[17],1);
 near(u[21]/u[22],toLinear(56/255)/toLinear(207/255));near(u[22],1);
 assert.equal(u[0],0);assert.equal(u[1],0);assert.equal(u[2],0);
 const a=render(f,{spread:0,intensity:0,uniformIntensity:0}),b=render(f,{spread:0,intensity:0,uniformIntensity:4});
 assert.equal(a[12],64);assert.ok(b[12]>a[12]&&b[13]===0&&b[14]===0);assert.ok(b[20]>0&&b[20]===b[21]&&b[21]===b[22]);
});
test('uniform slider increases the halo of a dim color without injecting other channels',()=>{
 const f=fixture(41,9,[184],[[0,0,64]]);let last=-1;
 for(const uniformIntensity of [0,1,2,4,8]){
  const p=render(f,{spread:2,intensity:0,uniformIntensity});const v=p[185*4+2];
  assert.ok(v>last);last=v;assert.equal(p[185*4],0);assert.equal(p[185*4+1],0);
 }
});
test('uniform and proportional emission share the same linear propagation kernel',()=>{
 const f=fixture(31,9,[137,141],[[64,0,0],[0,255,0]]),u=packUniformEmitters(f.raw,f.mask),gain=3,uniform=4;
 const joint=Float32Array.from(f.emit,(v,i)=>gain*v+uniform*u[i]);
 const a=radialField(f.emit,f.w,f.h,20),b=radialField(u,f.w,f.h,20),c=radialField(joint,f.w,f.h,20);
 for(let i=0;i<c.length;i++)near(c[i],gain*a[i]+uniform*b[i]);
});

test('finite pixel footprint resolves the sharp optical lobe at adjoining edges',()=>{
 for(const spread of [1,2,20,240]){
  assert.ok(pixelIrradiance(1,0,spread)>irradiance(1,spread)*1.5);
  assert.ok(pixelIrradiance(1,0,spread)/pixelIrradiance(2,0,spread)>irradiance(1,spread)/irradiance(2,spread));
  near(pixelIrradiance(1,2,spread),pixelIrradiance(-2,1,spread));
  assert.ok(pixelIrradiance(0,0,spread)>pixelIrradiance(1,0,spread));
 }
 assert.equal(pixelIrradiance(1,0,0),0);
 const a=fixture(31,9,[137,141],[[255,0,0],[0,0,255]]),p=preparePropagation(a.emit,a.w,a.h),k=prepareKernel(a.w,a.h,2,p);
 const x=radialField(a.emit,a.w,a.h,2,p,k),y=radialField(a.emit,a.w,a.h,2,p);assert.deepEqual(x,y);
});

test('two signed controls span all nine independent radial profile combinations',()=>{
 const spread=20,nearD=2,farD=16;
 for(const intensityBias of [-1,0,1])for(const saturationBias of [-1,0,1]){
  const n=distributionProfile(nearD,spread,intensityBias),f=distributionProfile(farD,spread,intensityBias);
  const a=saturationRetention(nearD,spread,saturationBias),b=saturationRetention(farD,spread,saturationBias);
  assert.equal(Math.sign(f-n),intensityBias);assert.equal(Math.sign(b-a),saturationBias);
  assert.ok(a>=0&&a<=1&&b>=0&&b<=1);
  assert.equal(distributionProfile(spread+1,spread,intensityBias),0);
 }
});
test('configurable convolution matches direct spectral mixing for all nine combinations',()=>{
 const w=11,h=9,spread=5,f=fixture(w,h,[23,49,71],[[64,0,0],[0,255,0],[0,0,255]]),a=f.emit,p=preparePropagation(a,w,h,true);
 for(const ib of [-1,0,1])for(const sb of [-1,0,1]){
  const kernels=prepareDistributionKernels(w,h,spread,p,ib,sb),out=distributionField(a,w,h,spread,p,kernels);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
   let v=0;
   for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
    const i=3*(yy*w+xx),peak=Math.max(a[i],a[i+1],a[i+2]);if(!peak)continue;
    v+=pixelIrradiance(x-xx,y-yy,spread,d=>distributionProfile(d,spread,ib)*(a[i+c]*saturationRetention(d,spread,sb)+peak*(1-saturationRetention(d,spread,sb))));
   }
   near(out[3*(y*w+x)+c],v);
  }
 }
});
test('all nine combinations are visible in composed pixels at small spread',()=>{
 const w=25,h=25,mid=12*w+12,spread=8,f=fixture(w,h,[mid],[[0,0,255]]),p=preparePropagation(f.emit,w,h,true);
 for(const ib of [-1,0,1])for(const sb of [-1,0,1]){
  const k=prepareDistributionKernels(w,h,spread,p,ib,sb),field=distributionField(f.emit,w,h,spread,p,k);
  const settings={mode:'distribution',intensity:8,spread,background:0,saturation:100,saturationDistribution:sb};
  const frame=compose(f.raw,f.mask,field,settings,new Uint8ClampedArray(f.raw.length));
  const n=rgb(frame,mid+2),far=rgb(frame,mid+6);
  assert.ok(n[2]>0&&far[2]>0,`invisible ${ib},${sb}: ${n} ${far}`);
  assert.equal(Math.sign(far[2]-n[2]),ib);
  if(sb===0){assert.equal(n[0],0);assert.equal(far[0],0);}
  else {const ns=1-n[0]/n[2],fs=1-far[0]/far[2];assert.ok(Math.sign(fs-ns)===sb,`saturation ${ib},${sb}: ${n} ${far}`);}
  assert.deepEqual(rgb(frame,mid),sb===1?[255,255,255]:[0,0,255]);
 }
});
test('configurable uniform and proportional basis retain linear additivity and optical mode is unchanged',()=>{
 const w=21,h=9,spread=6,f=fixture(w,h,[91,97],[[64,0,0],[0,0,255]]),a=f.emit,b=packUniformEmitters(f.raw,f.mask),ab=Float32Array.from(a,(v,i)=>2*v+3*b[i]);
 const pa=preparePropagation(a,w,h,true),pb=preparePropagation(b,w,h,true),pc=preparePropagation(ab,w,h,true),k=prepareDistributionKernels(w,h,spread,pa,-.5,.75);
 const fa=distributionField(a,w,h,spread,pa,k),fb=distributionField(b,w,h,spread,pb,k),fc=distributionField(ab,w,h,spread,pc,k);
 for(let i=0;i<fc.length;i++)near(fc[i],2*fa[i]+3*fb[i]);
 const settings={spread:6,intensity:4,background:0,saturation:100},old=render(f,settings),fresh=render(f,{...settings,mode:'optical',saturationDistribution:1});
 assert.deepEqual(old,fresh);
});
