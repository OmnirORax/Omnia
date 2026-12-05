import test from 'node:test';
import assert from 'node:assert/strict';
import {dotProfile,paintDot,response,spectralRetention} from '../src/scene/bloomLabDot.mjs';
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

test('shaped intensity profiles include genuine flat and outward-rising centers, not just a ring over a bright point',()=>{
 const n=dotProfile(size,80,-1),f=dotProfile(size,80,0),o=dotProfile(size,80,1);
 assert.ok(n[mid]>n[mid+40]&&n[mid+40]>n[mid+70]);
 assert.equal(f[mid],f[mid+40]);assert.equal(f[mid+40],f[mid+70]);
 assert.ok(o[mid]<o[mid+40]&&o[mid+40]<o[mid+70]);
 assert.equal(f[mid+81],0);assert.equal(o[mid+81],0);
 for(const field of [n,f,o])assert.ok(Math.abs(field.reduce((a,b)=>a+b,0)-10)<.02);
 for(const bias of [-.5,.5]){
  const field=dotProfile(size,80,bias),other=bias<0?n:o;
  for(const d of [0,1,10,40,70,100])assert.ok(Math.abs(field[mid+d]-(f[mid+d]+other[mid+d])/2)<1e-7);
 }
});
test('all nine isolated intensity and saturation combinations survive actual display encoding',()=>{
 const spread=24;
 for(const i of [-1,0,1])for(const s of [-1,0,1]){
  const field=dotProfile(size,spread,i),out=paintDot(field,[0,0,255],9,'pure',new Uint8ClampedArray(size*size*4),spread,s);
  const a=4*(mid+4),b=4*(mid+18);
  assert.ok(out[a+2]>0&&out[b+2]>0);
  assert.equal(Math.sign(out[b+2]-out[a+2]),i);
  if(s===0){assert.equal(out[a],0);assert.equal(out[b],0);}
  else assert.equal(Math.sign(out[a]/out[a+2]-out[b]/out[b+2]),s);
  assert.equal(Math.sign(spectralRetention(18,spread,s)-spectralRetention(4,spread,s)),s);
 }
});
test('zero saturation bias exactly restores original single-emitter rendering',()=>{
 const field=dotProfile(size,80),a=render(field,[0,102,255],7,'neutral');
 const b=paintDot(field,[0,102,255],7,'neutral',new Uint8ClampedArray(a.length),80,0);
 assert.deepEqual(a,b);
});

test('flipping either distribution cannot change the common spatial support',()=>{
 const size=65,half=32,mid=half*size+half;
 for(const spread of [1,2,8,17,30]){
  const reference=dotProfile(size,spread,0);
  for(const bias of [-1,-.75,-.25,0,.25,.75,1]){
   const field=dotProfile(size,spread,bias);
   for(let p=0;p<field.length;p++){
    assert.equal(field[p]>0,reference[p]>0);
    if(Math.hypot(p%size-half,Math.floor(p/size)-half)>spread+Math.SQRT1_2)assert.equal(field[p],0);
   }
   for(const saturation of [-1,0,1])for(const mode of ['pure','neutral']){
    const frame=paintDot(field,[0,102,255],18,mode,new Uint8ClampedArray(size*size*4),spread,saturation);
    for(let p=0;p<field.length;p++)if(reference[p]===0){
     assert.equal(frame[p*4],0);assert.equal(frame[p*4+1],0);assert.equal(frame[p*4+2],0);
    }
   }
   assert.equal(field[mid+spread+1],0);
  }
 }
});
