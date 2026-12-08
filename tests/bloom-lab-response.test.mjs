import test from 'node:test';
import assert from 'node:assert/strict';
import {emissionPower,emissionGain,emissionFalloff} from '../src/scene/bloomLabReworkMath.ts';
test('exposure remains effective after distance attenuation',()=>{
 for(const s of [11,25,80])for(const d of [1,3,5]){
  const old=emissionPower(8,d,s,false),next=emissionPower(8,d,s,true);
  assert.ok(next>old&&next<emissionGain(8));
  assert.ok(emissionPower(8,d,s,true)>emissionPower(4,d,s,true));
  assert.equal(old,emissionGain(8)*emissionFalloff(d,s));
 }
});
test('both responses preserve zero, reach, monotonic falloff and peak limits',()=>{
 for(const exposed of [false,true])for(const i of [0,.5,1,8,100]){
  assert.equal(emissionPower(i,0,11,exposed),emissionGain(i));
  assert.equal(emissionPower(i,11,11,exposed),0);
  assert.equal(emissionPower(i,20,11,exposed),0);
  assert.equal(emissionPower(i,0,0,exposed),0);
  let prev=1;
  for(let d=0;d<=11;d+=.25){
   const p=emissionPower(i,d,11,exposed);assert.ok(p>=0&&p<=prev);prev=p;
  }
 }
});
