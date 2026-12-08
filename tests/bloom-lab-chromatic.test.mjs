import test from 'node:test';
import assert from 'node:assert/strict';
import {blendMoments,chromaticBlend} from '../src/scene/bloomLabBlend.ts';
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const mix=(a,b)=>chromaticBlend(add(a,b),add(blendMoments(a),blendMoments(b)));
test('white does not bleach an equally strong chromatic emitter',()=>{
 assert.deepEqual(mix([1,0,0],[1,1,1]),[1,0,0]);
 assert.deepEqual(mix([0,1,0],[1,1,1]),[0,1,0]);
});
test('non-opposing colors blend; complementary cancellation darkens continuously',()=>{
 assert.deepEqual(mix([1,0,0],[0,0,1]),[1,0,1]);
 assert.deepEqual(mix([1,0,0],[0,1,1]),[0,0,0]);
 for(const e of [.1,.01,.001]){
  const out=mix([1+e,0,0],[0,1,1]);
  assert.ok(Math.abs(out[0]-e)<1e-10);
  assert.deepEqual(out.slice(1),[0,0]);
 }
});
test('pure neutral emission survives and suppression never amplifies RGB',()=>{
 for(const rgb of [[1,1,1],[.3,.3,.3],[0,0,0]])assert.deepEqual(chromaticBlend(rgb,blendMoments(rgb)),rgb);
 for(const a of [[.9,.4,.1],[.9,.9,.9],[.1,0,.4]])for(const b of [[1,0,0],[.5,.5,.5],[0,1,1]]){
  const rgb=add(a,b),out=mix(a,b);
  assert.ok(out.every((v,i)=>v>=0&&v<=rgb[i]+1e-10));
 }
});
