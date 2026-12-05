import test from 'node:test';
import assert from 'node:assert/strict';
import {toLinear,toDisplay,propagationScales,radialField,packEmitters,compose} from '../src/scene/bloomLabLanding.mjs';
function suite(test,assert){
 const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
 const fixture=(w,h,sites,colors)=>{
  const mask=new Float32Array(w*h),raw=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<w*h;i++)raw.set([0,255,0,255],i*4);
  sites.forEach((s,i)=>{mask[s]=1;raw.set([...colors[i],255],s*4);});
  return {w,h,mask,raw,source:packEmitters(raw,mask)};
 };
 const render=(f,settings)=>{const s={intensity:8,spread:15,background:0,saturation:100,...settings};return compose(f.raw,f.mask,radialField(f.source.packed,f.w,f.h,s.spread),s,new Uint8ClampedArray(f.raw.length),radialField(f.source.baseline,f.w,f.h,s.spread));};
 const rgb=(p,i)=>Array.from(p.slice(i*4,i*4+3));
 test("sRGB transfer round trips; display encoding is nonlinear",()=>{for(const x of [0,.02,.1,.5,1])near(toDisplay(toLinear(x)),x);near(toDisplay(.5),.73535698);});
 test("white and partially saturated emitters preserve all actual linear RGB components",()=>{
  const f=fixture(21,3,[30,32],[[255,255,255],[56,207,98]]);
  for(let c=0;c<3;c++)near(f.source.packed[90+c],1);
  near(f.source.packed[96],toLinear(56/255)/toLinear(207/255));near(f.source.baseline[98],toLinear(98/255));
  const p=render(fixture(21,3,[31],[[56,207,98]]),{spread:8});const c=rgb(p,33);assert.ok(c[1]>c[2]&&c[2]>c[0]&&c[0]>0);
 });
 test("linear convolution matches brute force, adds sources, and is symmetric",()=>{
  const w=9,h=7,sites=[1,23,58],f=fixture(w,h,sites,[[255,0,0],[0,255,0],[0,0,255]]),s=4,field=radialField(f.source.packed,w,h,s);
  for(let i=0;i<w*h;i++)for(let c=0;c<3;c++){
   const x=i%w,y=Math.floor(i/w);let v=0;
   for(const k of sites){const dx=x-k%w,dy=y-Math.floor(k/w);for(const l of propagationScales(s))if(Math.abs(dx)<=l.spread&&Math.abs(dy)<=l.spread)v+=l.weight*f.source.packed[k*3+c]*Math.exp(-Math.log(255)*(dx*dx+dy*dy)/(l.spread*l.spread));}
   near(field[3*i+c],v);
  }
  const a=fixture(31,9,[137],[[255,0,0]]),b=fixture(31,9,[141],[[0,0,255]]),both=fixture(31,9,[137,141],[[255,0,0],[0,0,255]]);
  const aa=radialField(a.source.packed,31,9,15),bb=radialField(b.source.packed,31,9,15),cc=radialField(both.source.packed,31,9,15);
  for(let i=0;i<cc.length;i++)near(cc[i],aa[i]+bb[i]);near(cc[139*3],cc[139*3+2]);
 });
 test("same-color overlap increases brightness; white is not ignored; complementary light mixes to neutral",()=>{
  const one=render(fixture(31,9,[137],[[255,0,0]]),{spread:15}),two=render(fixture(31,9,[137,141],[[255,0,0],[255,0,0]]),{spread:15});assert.ok(two[139*4]>one[139*4]);
  const w=rgb(render(fixture(31,9,[137,141],[[255,255,255],[0,0,255]]),{spread:15}),139);assert.ok(w[2]>w[0]&&w[0]===w[1]&&w[0]>0);
  const n=rgb(render(fixture(31,9,[137,141],[[255,255,0],[0,0,255]]),{spread:15}),139);assert.ok(n[0]>0&&n[0]===n[1]&&n[1]===n[2]);
 });
 test("wider spread extends visible emission without weakening previous bands",()=>{
  const w=481,h=21,mid=10*w+240,sites=[];
  for(let y=-7;y<=7;y++)for(let x=-3;x<=3;x++)if(Math.abs(x)>=2||Math.abs(y)<=1)sites.push(mid+y*w+x);
  const f=fixture(w,h,sites,sites.map(()=>[255,0,0]));
  let lastField,lastReach=0;
  for(const spread of [20,50,80,160,240]){
   const field=radialField(f.source.packed,w,h,spread);
   if(lastField)for(let i=0;i<field.length;i++)assert.ok(field[i]+1e-6>=lastField[i]);
   lastField=field;
   const pixels=render(f,{spread,intensity:8});let reach=0;
   for(let d=4;d<=240;d++)if(pixels[(mid+d)*4]>=16)reach=d;
   assert.ok(reach>lastReach,`spread ${spread}: ${reach} <= ${lastReach}`);lastReach=reach;
   assert.equal(pixels[(mid+8)*4+1],0);
  }
  const max=render(f,{spread:240,intensity:8}),middle=render(f,{spread:240,intensity:4});
  assert.ok(max[(mid+120)*4]>=45);
  assert.ok(middle[(mid+80)*4]>=25);
  assert.ok(max[(mid+120)*4]>middle[(mid+120)*4]);
 });
 test("dense text-like geometry retains bright sharp cores and distinguishable gaps",()=>{
  const w=181,h=81,sites=[];
  for(let cy=13;cy<h-10;cy+=27)for(let cx=10;cx<w-10;cx+=15)
   for(let y=-10;y<=10;y++)for(let x=-3;x<=3;x++)if(Math.abs(x)>=2||Math.abs(y)<=1)sites.push((cy+y)*w+cx+x);
  const f=fixture(w,h,sites,sites.map(()=>[0,255,0]));
  const frame=render(f,{spread:240,intensity:8}),gap=40*w+77,ink=40*w+70;
  assert.equal(frame[ink*4+1],255);
  assert.ok(frame[gap*4+1]>0&&frame[gap*4+1]<=245);
  assert.equal(frame[gap*4],0);assert.equal(frame[gap*4+2],0);
 });
 test("intensity changes glow monotonically; sharp opaque ink remains independent of spread",()=>{
  const f=fixture(101,9,[454],[[63,120,190]]),frames=[0,2,4,8].map(intensity=>render(f,{intensity,spread:80}));
  for(let j=1;j<frames.length;j++)assert.ok(frames[j][455*4+2]>frames[j-1][455*4+2]);
  assert.ok(frames[0][455*4+2]>0);assert.deepEqual(rgb(frames[0],454),[63,120,190]);
  const zero=render(f,{spread:0});assert.deepEqual(rgb(zero,454),rgb(frames[3],454));assert.deepEqual(rgb(zero,455),[0,0,0]);
 });
 test("off-ink wallpaper is not an emitter; independent saturation and background controls",()=>{
  const f=fixture(21,3,[31],[[255,0,0]]),p=render(f,{spread:12});assert.ok(p[32*4]>0);assert.equal(p[32*4+1],0);
  const neutral=render(f,{spread:12,saturation:0});for(let i=0;i<neutral.length;i+=4)assert.ok(neutral[i]===neutral[i+1]&&neutral[i+1]===neutral[i+2]);
  assert.equal(render(f,{intensity:0,background:.5,spread:0})[1],128);
 });
 test("HDR slider produces strong distant neon without independently clipping channels",()=>{
  const f=fixture(1,1,[],[]),field=new Float32Array([.02,.005,0]),baseline=new Float32Array(3);
  const frame=intensity=>compose(f.raw,f.mask,field,{intensity,spread:80,background:0,saturation:100},new Uint8ClampedArray(4),baseline);
  const low=frame(2),mid=frame(4),high=frame(8);
  assert.ok(high[0]>180&&high[0]>mid[0]&&mid[0]>low[0]);
  assert.ok(high[1]>0&&high[1]<high[0]&&high[2]===0);
  near(toLinear(high[1]/255)/toLinear(high[0]/255),.25,.01);
 });

}
suite(test,assert);
