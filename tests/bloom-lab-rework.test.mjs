import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceDirection,sourceVote,resolveVote,emissionGain,emissionFalloff,emissionBlendWeight} from '../src/scene/bloomLabReworkMath.ts';
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const close=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-10,`${a} != ${b}`));
test('single source retains exact normalized RGB; white has no chromatic vote',()=>{
 for(const rgb of [[1,0,0],[0,.5,1],[.8,.4,.2],[1,.9,.95],[1,1,1],[0,0,0]]){
  for(const recover of [false,true])close(resolveVote(sourceVote(rgb),rgb,recover),sourceDirection(rgb));
 }
 assert.deepEqual(sourceVote([1,1,1]),[0,0,0,0]);
});
test('red plus white stays red, red plus blue blends magenta without seam bias',()=>{
 const red=[1,0,0],white=[1,1,1],blue=[0,0,1];
 for(const recover of [false,true]){
  close(resolveVote(add(sourceVote(red),sourceVote(white)),red,recover),red);
  close(resolveVote(add(sourceVote(red),sourceVote(blue)),red,recover),[1,0,1]);
 }
});
test('opposing hues retain scalar emission and expose the unavoidable ambiguity',()=>{
 const red=[1,0,0],cyan=[0,1,1],mix=add(sourceVote(red),sourceVote(cyan).map(x=>2*x));
 close(resolveVote(mix,red,false),[1,1,1]);
 close(resolveVote(mix,red,true),red);
 close(resolveVote(mix,cyan,true),cyan);
});
test('one gain is monotonic, no hard plateau, halo vanishes at spread and cannot exceed half gain at outside pixels',()=>{
 let prev=-1;
 for(const i of [0,.1,1,2,4,8,100]){
  const g=emissionGain(i);assert.ok(g>prev&&g<1);prev=g;
  for(const s of [1,15,80]){
   assert.ok(g*emissionFalloff(1,s)<=g/2);
   assert.equal(emissionFalloff(s,s),0);
   assert.equal(emissionFalloff(s+1,s),0);
  }
 }
});
test('color blending is identically zero in the protected neighborhood, monotonic beyond',()=>{
 for(const s of [1,10,80])for(const p of [0,2,30]){
  assert.equal(emissionBlendWeight(p,s,p),0);
  if(s<=p){assert.equal(emissionBlendWeight(s,s,p),0);continue;}
  let prev=0;
  for(let i=1;i<=100;i++){
   const n=emissionBlendWeight(p+(s-p)*i/100,s,p);
   assert.ok(n>=prev&&n<=1);prev=n;
  }
  assert.equal(emissionBlendWeight(s,s,p),1);
 }
});
