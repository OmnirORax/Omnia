import test from 'node:test';
import assert from 'node:assert/strict';
import {tailFalloff} from '../src/scene/bloomLabFalloff.ts';
test('distance tail starts at one, falls continuously, ends exactly at reach',()=>{
 for(const r of [1,15,80])for(const h of [.5,2,15]){
  assert.equal(tailFalloff(0,r,h),1);
  assert.equal(tailFalloff(r,r,h),0);
  assert.equal(tailFalloff(r+1,r,h),0);
  let prev=1;
  for(let i=1;i<=100;i++){
   const n=tailFalloff(r*i/100,r,h);assert.ok(n<=prev&&n>=0);prev=n;
  }
 }
 assert.equal(tailFalloff(0,0,2),0);
});
test('extending tail leaves the initial decay nearly unchanged, rather than stretching it',()=>{
 const short=tailFalloff(1,15,2),long=tailFalloff(1,80,2);
 assert.ok(long>short&&long-short<.01);
 assert.ok(Math.abs(tailFalloff(2,80,2)-.5)<.002);
 assert.ok(tailFalloff(10,80,2)<.11);
 assert.ok(tailFalloff(30,80,2)>0);
});
