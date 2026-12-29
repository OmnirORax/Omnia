import test from 'node:test';
import assert from 'node:assert/strict';
import {radialWeight,radialKernel,limitRadiance,equalPeak} from '../src/scene/bloomLabRadialMath.ts';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('one normalized separable radial Gaussian, independent of color',()=>{
 for(const s of [0,1,11,15,80]){
  const w=radialKernel(s);
  near(w[0]+2*w.slice(1).reduce((a,b)=>a+b,0),1);
  for(let i=1;i<w.length;i++)assert.ok(w[i]<w[i-1]);
  if(s>0)near(radialWeight(s,s),1/255);
 }
 // Equal Euclidean distances have the same weight prior to truncation.
 const w=radialKernel(15);
 near(w[3]*w[4],w[0]*w[5]);
});
test('RGB contributions add and limiter preserves ratios, including true neutral mixtures',()=>{
 const red=[2,0,0],blue=[0,0,2],cyan=[0,2,2];
 assert.deepEqual(limitRadiance(red.map((v,i)=>v+blue[i])),[2/3,0,2/3]);
 assert.deepEqual(limitRadiance(red.map((v,i)=>v+cyan[i])),[2/3,2/3,2/3]);
 for(const p of [.1,1,8,100]){
  const c=limitRadiance([p,p/2,0]);near(c[0]/c[1],2);assert.ok(c[0]<1);
 }
});
test('equal-peak experiment changes only emission strength, never source hue',()=>{
 assert.deepEqual(equalPeak([.1,.05,0]),[1,.5,0]);
 assert.deepEqual(equalPeak([0,0,0]),[1,1,1]);
 assert.deepEqual(equalPeak([1,0,0]),[1,0,0]);
});
