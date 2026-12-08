import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceBlendWeight} from '../src/scene/bloomLabBlend.ts';
test('no blending anywhere inside the protected source neighborhood',()=>{
 for(const r of [.25,2,30])for(const d of [0,r/2,r])assert.equal(sourceBlendWeight(d,r),0);
});
test('outside the protected neighborhood the original blend returns continuously',()=>{
 for(const r of [.25,2,30]){
  assert.equal(sourceBlendWeight(r*1.5,r),.5);
  assert.equal(sourceBlendWeight(r*2,r),1);
  assert.equal(sourceBlendWeight(r*3,r),1);
  let prev=0;
  for(let i=0;i<=100;i++){const w=sourceBlendWeight(r+r*i/100,r);assert.ok(w>=prev&&w<=1);prev=w;}
 }
 assert.equal(sourceBlendWeight(0,0),1);
});
