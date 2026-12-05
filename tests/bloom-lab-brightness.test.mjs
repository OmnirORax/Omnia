import test from 'node:test';
import assert from 'node:assert/strict';
import {chromaticBrightness} from '../src/scene/bloomLabBlend.ts';
test('brightness endpoints preserve black and never exceed display white',()=>{
 for(const r of [0,.5,1]){
  assert.equal(chromaticBrightness(0,r),0);
  assert.ok(Math.abs(chromaticBrightness(1,r)-1)<1e-12);
  assert.ok(Math.abs(chromaticBrightness(8,r)-1)<1e-12);
 }
});
test('response comparison is ordered and monotonic',()=>{
 let prev=[0,0,0];
 for(let i=1;i<100;i++){
  const p=i/100,values=[0,.5,1].map(r=>chromaticBrightness(p,r));
  assert.equal(values[0],p);
  assert.ok(values[0]<values[1]&&values[1]<values[2]);
  assert.ok(values.every((v,j)=>v>prev[j]&&v<=1));
  prev=values;
 }
});
