import test from 'node:test';
import assert from 'node:assert/strict';
import {uniformSourceDirection,uniformCore,uniformGlowPeak} from '../src/scene/bloomLabUniform.ts';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
test('equal peak and preserved ratios for all source colors including neutral and black',()=>{
 for(const rgb of [[1,0,0],[0,.1,0],[0,0,.001],[1,.8,.2],[.5,.5,.5],[0,0,0]]){
  const dir=uniformSourceDirection(rgb);
  near(Math.max(...dir),1);
  uniformCore(rgb,0).forEach((v,i)=>near(v,rgb[i]));
  near(Math.max(...uniformCore(rgb,1)),1);
  near(Math.max(...uniformCore(rgb,8)),1);
 }
});
test('single control increases halo without a dead upper range or an overbright plateau',()=>{
 let prev=-1;
 for(const i of [0,.1,1,2,4,8,100]){
  const p=uniformGlowPeak(i,0,40,1.5);
  assert.ok(p>prev&&p<.5);
  assert.ok(p<=Math.min(i,1));
  prev=p;
 }
});
test('same falloff regardless of color; monotonic and bounded by spread',()=>{
 for(const spread of [1,15,80]){
  let prev=1;
  for(let i=0;i<=100;i++){
   const p=uniformGlowPeak(8,i*spread/100,spread,1.5);
   assert.ok(p>=0&&p<=prev);prev=p;
  }
  assert.equal(uniformGlowPeak(8,spread,spread,1.5),0);
 }
 assert.equal(uniformGlowPeak(8,0,0,1.5),0);
});
