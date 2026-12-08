import test from 'node:test';
import assert from 'node:assert/strict';
import {blendMoments,restoreBlend} from '../src/scene/bloomLabBlend.ts';
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const mix=(a,b)=>({rgb:add(a,b),moments:add(blendMoments(a),blendMoments(b))});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('white contributes light without diluting a red hue',()=>{
 const {rgb,moments}=mix([1,0,0],[1,1,1]);
 for(const continuous of [false,true])assert.deepEqual(restoreBlend(rgb,moments,continuous),[2,0,0]);
});
test('red and blue retain their blended hue and peak',()=>{
 const {rgb,moments}=mix([1,0,0],[0,0,1]);
 assert.deepEqual(restoreBlend(rgb,moments,false),[1,0,1]);
 const c=restoreBlend(rgb,moments,true);
 near(c[0],1);near(c[2],1);assert.ok(c[1]>0&&c[1]<1);
});
test('uniform source ratios and exact neutral cancellation are preserved',()=>{
 for(const rgb of [[.8,.4,.2],[0,0,0],[1,1,1]]){
  for(const mode of [false,true])restoreBlend(rgb,blendMoments(rgb),mode).forEach((v,i)=>near(v,rgb[i]));
 }
 const {rgb,moments}=mix([1,0,0],[0,1,1]);
 for(const mode of [false,true])assert.deepEqual(restoreBlend(rgb,moments,mode),[1,1,1]);
});
test('continuous variant approaches neutral continuously at complementary cancellation',()=>{
 for(const e of [.01,.001,.0001]){
  const {rgb,moments}=mix([1+e,0,0],[0,1,1]);
  const out=restoreBlend(rgb,moments,true);
  near(Math.max(...out),1+e);
  assert.ok(Math.max(...out)-Math.min(...out)<(1+e)*Math.sqrt(e));
 }
});
