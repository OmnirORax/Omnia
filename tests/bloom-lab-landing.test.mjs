import test from 'node:test';
import assert from 'node:assert/strict';
import {emitter,envelope,propagationScales,nearestInk,radialField,packEmitters,compose} from '../src/scene/bloomLabLanding.mjs';
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const fixture=(w,h,sites,colors)=>{
 const mask=new Float32Array(w*h),raw=new Uint8ClampedArray(w*h*4);
 for(let i=0;i<w*h;i++){raw.set([0,255,0,255],i*4);}
 sites.forEach((s,i)=>{mask[s]=1;raw.set([...colors[i],255],s*4);});
 return {w,h,mask,raw,geometry:nearestInk(mask,w,h),source:packEmitters(raw,mask)};
};
function render(f,settings){return compose(f.raw,f.mask,f.geometry,f.source,radialField(f.source.packed,f.w,f.h,settings.spread),{intensity:8,spread:15,background:0,saturation:100,...settings},new Uint8ClampedArray(f.raw.length),radialField(f.source.baseline,f.w,f.h,settings.spread));}
test('actual Euclidean geometry and radial sum agree with brute force',()=>{
 const w=9,h=7,sites=[1,23,58],f=fixture(w,h,sites,[[255,0,0],[0,255,0],[0,0,255]]),s=4,field=radialField(f.source.packed,w,h,s);
 for(let i=0;i<w*h;i++){
  const x=i%w,y=Math.floor(i/w),d=Math.min(...sites.map(k=>Math.hypot(x-k%w,y-Math.floor(k/w))));near(f.geometry.distance[i],d);
  for(let c=0;c<4;c++){
   let v=0;for(const k of sites){const dx=x-k%w,dy=y-Math.floor(k/w);for(const l of propagationScales(s))if(Math.abs(dx)<=l.spread&&Math.abs(dy)<=l.spread)v+=l.weight*f.source.packed[k*4+c]*Math.exp(-Math.log(255)*(dx*dx+dy*dy)/(l.spread*l.spread));}
   near(field[4*i+c],v,1e-4);
  }
 }
});
test('source chromatic direction excludes neutral component without removing scalar emission',()=>{
 assert.deepEqual(emitter(0,1,0),[0,1,0,1]);assert.deepEqual(emitter(1,1,1),[1,1,1,0]);
 const e=emitter(.25,.75,.5);near(e[0],0);near(e[1],1);near(e[2],.5);
 const f=fixture(15,9,[67],[[56,207,98]]),p=render(f,{spread:8});
 for(let i=0;i<f.mask.length;i++)if(!f.mask[i]&&p[4*i+1]>0){assert.equal(p[4*i],0);assert.ok(Math.abs(p[4*i+2]-p[4*i+1]*42/151)<=1);}
});
test('equal peak and reach for every hue and white; off-source wallpaper cannot emit',()=>{
 const colors=[[255,0,0],[0,255,0],[0,0,255],[255,255,255]],frames=colors.map(c=>render(fixture(21,11,[115],[c]),{spread:9}));
 for(let i=0;i<frames[0].length;i+=4){const peak=f=>Math.max(f[i],f[i+1],f[i+2]);for(const f of frames)assert.equal(peak(f),peak(frames[0]));if(i!==115*4)assert.equal(frames[0][i+1],0);}
});
test('intensity and spread respond monotonically without changing full ink geometry',()=>{
 const f=fixture(101,9,[454],[[63,120,190]]),at=(p,i)=>Math.max(...p.slice(i*4,i*4+3));
 for(const s of [1,15,80]){
  let prev=1;for(let d=0;d<=s;d++){const v=envelope(d,s);assert.ok(v<=prev);prev=v;}assert.equal(envelope(s,s),0);
 }
 const nearFrames=[0,2,4,8].map(intensity=>render(f,{intensity,spread:80}));
 for(let j=1;j<nearFrames.length;j++)assert.ok(at(nearFrames[j],455)>at(nearFrames[j-1],455));
 const short=render(f,{spread:15}),long=nearFrames[3],zero=render(f,{spread:0});
 assert.equal(at(short,474),0);assert.ok(at(long,464)>0);assert.equal(at(zero,455),0);
 assert.deepEqual(short.slice(454*4,454*4+4),long.slice(454*4,454*4+4));
 assert.deepEqual(zero.slice(454*4,454*4+4),long.slice(454*4,454*4+4));
});
test('actual source contributions blend everywhere without a protected color region or dark cancellation',()=>{
 const f=fixture(21,9,[91,97],[[255,0,0],[0,0,255]]),p=render(f,{spread:15});
 assert.ok(p[92*4]>p[92*4+2]&&p[92*4+2]>0);
 assert.ok(p[94*4]>0&&p[94*4+2]>0);
 const c=fixture(21,9,[91,97],[[255,0,0],[0,255,255]]),q=render(c,{spread:15});assert.ok(q[94*4]>0&&q[94*4]===q[94*4+1]&&q[94*4]===q[94*4+2]);
});
test('zero intensity preserves raw ink; saturation and background are independent',()=>{
 const f=fixture(15,9,[67],[[56,207,98]]),zero=render(f,{intensity:0,spread:80});assert.deepEqual([...zero.slice(67*4,67*4+4)],[56,207,98,255]);assert.ok(zero[68*4+1]>0);
 const neutral=render(f,{spread:8,saturation:0});for(let i=0;i<neutral.length;i+=4){assert.equal(neutral[i],neutral[i+1]);assert.equal(neutral[i],neutral[i+2]);}
 const bg=render(f,{intensity:0,background:.5,spread:0});assert.equal(bg[1],128);
});

test('relative color weights preserve local dominance across large spreads',()=>{
 const mix=fixture(101,3,[150,160],[[255,0,0],[0,0,255]]),i=152*4;
 for(const spread of [20,50,80,160,240]){
  const field=radialField(mix.source.packed,mix.w,mix.h,spread);
  const oldRatio=Math.exp(-Math.log(255)*(8*8-2*2)/(spread*spread));
  assert.ok(field[i+2]/field[i]<oldRatio);
 }
});
test('isolated source retains the accepted expandable profile at any spread',()=>{
 const f=fixture(501,3,[751],[[0,255,0]]);let last=0;
 for(const spread of [20,50,80,160,240]){
  const p=render(f,{spread});let reach=0;
  for(let d=1;d<=240;d++){
   const j=4*(751+d);
   assert.equal(p[j],0);assert.equal(p[j+2],0);
   near(p[j+1],255*envelope(d,spread),.51);
   if(p[j+1]>=16)reach=d;
  }
  assert.ok(reach>last);last=reach;
  assert.ok(p[(751+Math.floor(spread/2))*4+1]>=29);
 }
});
test('dense ink still extends its visible halo at large spreads; no neutral injection',()=>{
 const w=521,h=9,sites=Array.from({length:41},(_,i)=>4*w+20+i),f=fixture(w,h,sites,sites.map(()=>[56,207,98]));let last=0;
 for(const spread of [20,50,80,160,240]){
  const p=render(f,{spread});let reach=0;
  for(let d=1;d<=240;d++){const i=4*(4*w+60+d);assert.equal(p[i],0);if(p[i+1]>=16)reach=d;}
  assert.ok(reach>last,`${spread}: ${reach} <= ${last}`);last=reach;
  assert.deepEqual([...p.slice((4*w+60)*4,(4*w+60)*4+4)],[69,255,121,255]);
 }
});
