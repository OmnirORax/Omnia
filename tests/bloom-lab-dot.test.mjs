import test from 'node:test';
import assert from 'node:assert/strict';
import {dotProfile,paintDot,response} from '../src/scene/bloomLabDot.mjs';
const size=513,mid=256*size+256;
const render=(field,color,stops,mode='pure')=>paintDot(field,color,stops,mode,new Uint8ClampedArray(size*size*4));
test('single point remains symmetric and radiance decreases with radius',()=>{
 for(const spread of [0,1,20,80,160,180]){
  const field=dotProfile(size,spread);
  for(let d=0;d<256;d++){assert.ok(field[mid+d]+1e-12>=field[mid+d+1]);assert.equal(field[mid+d],field[mid-d]);}
  if(!spread)assert.equal(field.reduce((a,b)=>a+b,0),1);
 }
});
test('fixed pure display response retains source RGB ratios',()=>{
 for(const v of [.001,.1,1,10,100,10000]){
  const c=response(v*.1,v*.3,v,'pure');
  assert.ok(Math.abs(c[0]/c[2]-.1)<1e-12);assert.ok(Math.abs(c[1]/c[2]-.3)<1e-12);
 }
});
test('pure primaries cannot acquire white; intensity increases visible radiance',()=>{
 for(const spread of [0,1,20,80,160,180]){
  const f=dotProfile(size,spread);
  for(const color of [[255,0,0],[0,255,0],[0,0,255]]){
   let prev;
   for(const stops of [-4,0,3,7,10,14,18]){
    const v=render(f,color,stops);
    for(const d of [0,2,8,32,64,128])for(let c=0;c<3;c++){
     const j=(mid+d)*4+c;
     if(!color[c])assert.equal(v[j],0);
     if(prev)assert.ok(v[j]>=prev[j]);
    }
    prev=v;
   }
  }
 }
});
test('standard neutral response creates white only from sufficiently high HDR radiance',()=>{
 const f=dotProfile(size,80),p=render(f,[0,102,255],7,'neutral'),at=d=>Array.from(p.slice(4*(mid+d),4*(mid+d)+3));
 assert.ok(at(0)[0]>240&&at(0)[2]===255);
 assert.equal(at(8)[0],0);assert.ok(at(8)[2]>200);
 assert.ok(at(32)[2]<at(16)[2]&&at(16)[2]<at(8)[2]);
});
