import test from 'node:test';
import assert from 'node:assert/strict';
import {blendMoments,smoothNeutralBlend} from '../src/scene/bloomLabBlend.ts';
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const mix=(a,b)=>smoothNeutralBlend(add(a,b),add(blendMoments(a),blendMoments(b)));
test('neutral light survives without being manufactured by complementary cancellation',()=>{
 assert.deepEqual(mix([1,0,0],[0,1,1]),[0,0,0]);
 assert.deepEqual(mix([1,1,1],[1,1,1]),[2,2,2]);
 assert.deepEqual(mix([1,0,0],[1,1,1]),[1.5,.5,.5]);
 assert.deepEqual(mix([1,0,0],[0,0,1]),[1,0,1]);
});
test('neutral suppression is continuous and never amplifies input channels',()=>{
 for(const a of [[1,.8,.6],[.1,0,.2],[1,1,1]])for(const b of [[1,0,0],[0,1,1],[.5,.5,.5]]){
  const rgb=add(a,b),out=mix(a,b);
  assert.ok(out.every((v,i)=>v>=0&&v<=rgb[i]+1e-10));
 }
 for(const n of [.999,1,1.001]){
  const out=mix([1,0,0],[n,n,n]);
  assert.ok(Math.abs(out[1]-.5)<.001);
 }
});
