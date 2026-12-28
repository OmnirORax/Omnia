import test from 'node:test';
import assert from 'node:assert/strict';
import {focusedKernel,focusedPower,focusedCore,equalPeak} from '../src/scene/bloomLabRadialMath.ts';
test('concentrated lobe stays fixed as spread grows and both kernels conserve their mass',()=>{
 assert.deepEqual(focusedKernel(20,true),focusedKernel(80,true));
 for(const spread of [1,11,80])for(const near of [true,false]){
  const w=focusedKernel(spread,near);
  assert.ok(Math.abs(w[0]+2*w.slice(1).reduce((a,b)=>a+b,0)-1)<1e-12);
  for(let i=1;i<w.length;i++)assert.ok(w[i]<w[i-1]);
 }
});
test('max intensity preserves a scalar halo response; green cannot produce red or blue',()=>{
 const power=focusedPower(.95,8);
 assert.ok(power<.65&&power>0);
 assert.ok(focusedPower(.1,8)>focusedPower(.1,4));
 assert.deepEqual(equalPeak([0,.001,0]).map(v=>v*power),[0,power,0]);
});
test('core increases from original color independently of the halo',()=>{
 for(const rgb of [[0,0,0],[.2,.7,.1],[0,1,0],[1,1,1]]){
  assert.deepEqual(focusedCore(rgb,0),rgb);
  const out=focusedCore(rgb,8);
  assert.ok(out.every((v,i)=>v>=rgb[i]&&v<=1));
 }
});
