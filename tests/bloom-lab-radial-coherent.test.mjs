import test from 'node:test';
import assert from 'node:assert/strict';
import {radialKernel,displayedEmission,displayedCore,peakResponse} from '../src/scene/bloomLabRadialMath.ts';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
test('attenuating a uniform color cannot add neutral light or change ratios',()=>{
 for(const encoded of [false,true])for(const power of [.001,.01,.1,1,8,100]){
  const green=displayedEmission([0,1,0],power,encoded);
  assert.equal(green[0],0);assert.equal(green[2],0);
  const mixed=displayedEmission([.1,.8,.2],power,encoded);
  near(mixed[0]/mixed[1],.125);near(mixed[2]/mixed[1],.25);
 }
});
test('same emitter response and normalized propagation keep peak halo below uniform core',()=>{
 for(const encoded of [false,true])for(const i of [0,.5,1,8,100]){
  const core=displayedCore([.01,.08,.02],i,encoded);
  for(const mass of [0,.1,.5,.9,1]){
   const halo=displayedEmission([.125,1,.25],i*mass,encoded);
   assert.ok(Math.max(...halo)<=Math.max(...core)+1e-10);
  }
  near(Math.max(...displayedEmission([0,1,0],i,encoded)),peakResponse(i,encoded));
 }
 const w=radialKernel(15);near(w[0]+2*w.slice(1).reduce((a,b)=>a+b,0),1);
});
test('intensity zero preserves the original core including black',()=>{
 for(const rgb of [[.1,.2,.4],[0,0,0],[1,1,1]])for(const encoded of [false,true])
  displayedCore(rgb,0,encoded).forEach((v,i)=>near(v,rgb[i]));
});
