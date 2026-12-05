import test from 'node:test';
import assert from 'node:assert/strict';
import {dotProfile,paintDot,paintDots,randomDots,moveDots,response,spectralRetention,distributionRadiance,apertureEnvelope,boundedRadiance} from '../src/scene/bloomLabDot.mjs';
const size=513,mid=256*size+256;
const render=(field,color,stops,mode=0)=>paintDot(field,color,stops,mode,new Uint8ClampedArray(size*size*4));
test('single point remains symmetric and radiance decreases with radius',()=>{
 for(const spread of [0,1,20,80,160,180]){
  const field=dotProfile(size,spread);
  for(let d=0;d<256;d++){assert.ok(field[mid+d]+1e-12>=field[mid+d+1]);assert.equal(field[mid+d],field[mid-d]);}
  if(!spread)assert.equal(field.reduce((a,b)=>a+b,0),1);
 }
});
test('fixed pure display response retains source RGB ratios',()=>{
 for(const v of [.001,.1,1,10,100,10000]){
  const c=response(v*.1,v*.3,v,0);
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
test('Khronos highlight response creates white only from sufficiently high HDR radiance',()=>{
 const f=dotProfile(size,80),p=render(f,[0,102,255],7,1),at=d=>Array.from(p.slice(4*(mid+d),4*(mid+d)+3));
 assert.ok(at(0)[0]>240&&at(0)[2]===255);
 assert.equal(at(32)[0],0);assert.ok(at(32)[2]>0);
 assert.ok(at(48)[2]<at(32)[2]&&at(32)[2]<at(16)[2]);
});
test('interior intensity profiles are exact radial reversals',()=>{
 for(const b of [0,.05,.25,.5,.75,1]){
  assert.equal(distributionRadiance(0,-b),1);assert.equal(distributionRadiance(1,b),1);
  for(let j=0;j<=100;j++){
   const t=j/100,a=distributionRadiance(t,-b),r=distributionRadiance(1-t,b);
   assert.ok(Math.abs(a-r)<1e-12);assert.ok(a>0&&a<=1);
   if(b===0)assert.equal(a,1);
   if(j>0&&b>0)assert.ok(a<distributionRadiance((j-1)/100,-b));
  }
 }
 const n=dotProfile(size,80,-1),f=dotProfile(size,80,0),o=dotProfile(size,80,1);
 assert.ok(n[mid]>n[mid+40]&&n[mid+40]>n[mid+70]);
 assert.equal(f[mid],1);assert.equal(f[mid],f[mid+40]);assert.ok(f[mid+70]<f[mid+40]);
 assert.ok(o[mid]<o[mid+40]&&o[mid+40]<Math.max(...o.slice(mid+40,mid+80)));
 assert.equal(f[mid+81],0);assert.equal(o[mid+81],0);
});
test('outward desaturation still combines with each intensity profile independently',()=>{
 const spread=80;
 for(const i of [-1,0,1])for(const amount of [0,.5,1]){
  const field=dotProfile(size,spread,i),out=paintDot(field,[0,0,255],5,0,new Uint8ClampedArray(size*size*4),spread,amount);
  const a=4*(mid+12),b=4*(mid+32);
  assert.ok(out[a+2]>0&&out[b+2]>0);
  assert.equal(Math.sign(out[b+2]-out[a+2]),i);
  if(amount===0){assert.equal(out[a],0);assert.equal(out[b],0);}
  else assert.ok(out[a]/out[a+2]<out[b]/out[b+2]);
  assert.equal(spectralRetention(0,spread,amount),1);
 }
});
test('zero outer desaturation leaves the spectrum untouched',()=>{
 const field=dotProfile(size,80),a=render(field,[0,102,255],7,1);
 const b=paintDot(field,[0,102,255],7,1,new Uint8ClampedArray(a.length),80,0);
 assert.deepEqual(a,b);
});

test('flipping either distribution cannot change the common spatial support',()=>{
 const size=65,half=32,mid=half*size+half;
 for(const spread of [1,2,8,17,30]){
  const reference=dotProfile(size,spread,0);
  for(const bias of [-1,-.75,-.25,0,.25,.75,1]){
   const field=dotProfile(size,spread,bias);
   for(let p=0;p<field.length;p++){
    if(reference[p]===0)assert.equal(field[p],0);
    if(Math.hypot(p%size-half,Math.floor(p/size)-half)>spread+Math.SQRT1_2)assert.equal(field[p],0);
   }
   for(const saturation of [0,.5,1])for(const mode of [0,.5,1]){
    const frame=paintDot(field,[0,102,255],18,mode,new Uint8ClampedArray(size*size*4),spread,saturation);
    for(let p=0;p<field.length;p++)if(reference[p]===0){
     assert.equal(frame[p*4],0);assert.equal(frame[p*4+1],0);assert.equal(frame[p*4+2],0);
    }
   }
   assert.equal(field[mid+spread+1],0);
  }
 }
});

test('highlight desaturation never changes dim colors or the display peak',()=>{
 for(const rgb of [[0,.01,.1],[.05,.1,.2],[.4,.5,.75],[.7,.76,.1]])
  for(const strength of [0,.25,.5,.75,1])assert.deepEqual(response(...rgb,strength),rgb);
 for(const p of [.77,1,2,8,32,128]){
  const pure=response(0,p*.1,p,0),full=response(0,p*.1,p,1);
  let prev=-1;
  for(const strength of [0,.25,.5,.75,1]){
   const c=response(0,p*.1,p,strength);
   assert.equal(c[2],pure[2]);assert.ok(c[0]>=prev);prev=c[0];
   assert.ok(Math.abs(c[0]-full[0]*strength)<1e-12);
  }
 }
});
test('white highlights follow radiance, not radius, when the intensity profile is flipped',()=>{
 const spread=80,near=dotProfile(size,spread,-1),far=dotProfile(size,spread,1);
 const a=paintDot(near,[0,0,255],7,1,new Uint8ClampedArray(size*size*4),spread,0);
 const b=paintDot(far,[0,0,255],7,1,new Uint8ClampedArray(size*size*4),spread,0);
 assert.ok(a[mid*4]>200&&a[(mid+78)*4]<10);
 assert.ok(b[mid*4]<10&&Math.max(...Array.from({length:79},(_,d)=>b[(mid+d)*4]))>200);
 const pure=paintDot(near,[0,0,255],7,0,new Uint8ClampedArray(size*size*4),spread,0);
 for(let i=0;i<pure.length;i+=4){assert.equal(pure[i],0);assert.equal(pure[i+1],0);assert.equal(pure[i+2],a[i+2]);}
});
test('flat intensity produces uniform highlight desaturation throughout the interior',()=>{
 const field=dotProfile(size,80,0),frame=paintDot(field,[0,102,255],5,.5,new Uint8ClampedArray(size*size*4),80,0);
 for(const d of [1,10,20,30])assert.deepEqual(frame.slice((mid+d)*4,(mid+d)*4+4),frame.slice(mid*4,mid*4+4));
});

test('two emitters translate the unchanged source profile, without altering nonoverlap pixels',()=>{
 const size=65,half=32,spread=8,f=dotProfile(size,spread,-1);
 const a={x:12,y:14,color:[0,0,255]},b={x:48,y:50,color:[255,0,0]};
 const paint=emitters=>paintDots(f,emitters,4,.5,new Uint8ClampedArray(size*size*4),spread);
 const single=paintDot(f,a.color,4,.5,new Uint8ClampedArray(size*size*4),spread);
 const aa=paint([a]),bb=paint([b]),both=paint([a,b]);
 for(let y=-8;y<=8;y++)for(let x=-8;x<=8;x++){
  const i=4*((a.y+y)*size+a.x+x),j=4*((half+y)*size+half+x);
  assert.deepEqual(both.slice(i,i+4),single.slice(j,j+4));
 }
 for(let i=0;i<both.length;i+=4)for(let c=0;c<3;c++)assert.equal(both[i+c],Math.max(aa[i+c],bb[i+c]));
});
test('coincident emitters sum radiance before existing display response, independently of order',()=>{
 const size=33,mid=16*size+16,spread=8,f=dotProfile(size,spread,0);
 const a={x:16,y:16,color:[0,0,255]},b={x:16,y:16,color:[255,255,0]};
 const paint=(emitters,strength)=>paintDots(f,emitters,0,strength,new Uint8ClampedArray(size*size*4),spread);
 for(const strength of [0,.5,1]){
  const both=paint([a,b],strength),white=paint([{...a,color:[255,255,255]}],strength);
  assert.deepEqual(both,white);assert.deepEqual(both,paint([b,a],strength));
  assert.ok(both[mid*4]>200);
 }
 const double=paint([a,a],0),single=paintDot(f,a.color,1,0,new Uint8ClampedArray(size*size*4),spread);
 assert.deepEqual(double,single);
});
test('position changes reuse source field and clip only at the canvas edge',()=>{
 const size=33,spread=8,f=dotProfile(size,spread,-1),snapshot=f.slice();
 const out=paintDots(f,[{x:0,y:0,color:[0,0,255]},{x:32,y:32,color:[255,0,0]}],3,0,new Uint8ClampedArray(size*size*4),spread);
 assert.ok(out[2]>0);assert.ok(out[(size*size-1)*4]>0);
 assert.equal(out[4*(16*size+16)+2],0);assert.deepEqual(f,snapshot);
});

test('random swarm motion preserves color, count and boundaries',()=>{
 let state=42;const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const dots=randomDots(40,513,random),colors=dots.map(d=>d.color.slice()),positions=dots.map(d=>[d.x,d.y]);
 assert.equal(dots.length,40);
 for(let i=0;i<240;i++)moveDots(dots,513,1/60,200,random);
 for(let i=0;i<dots.length;i++){
  const d=dots[i];assert.ok(d.x>=0&&d.x<=512&&d.y>=0&&d.y<=512);
  assert.deepEqual(d.color,colors[i]);assert.ok(d.x!==positions[i][0]||d.y!==positions[i][1]);
  assert.equal(Math.max(...d.color),255);assert.equal(Math.min(...d.color),0);
 }
});
test('reused HDR scratch buffer yields identical frames, clears previous positions',()=>{
 const size=65,spread=12,f=dotProfile(size,spread,-1),scratch=new Float64Array(size*size*3);
 const dots=randomDots(12,size,()=>.4).map(d=>({...d,x:Math.round(d.x),y:Math.round(d.y)}));
 const paint=(emitters,buffer)=>paintDots(f,emitters,3,.5,new Uint8ClampedArray(size*size*4),spread,0,buffer);
 assert.deepEqual(paint(dots,scratch),paint(dots));
 for(const d of dots){d.x=60;d.y=60;}
 assert.deepEqual(paint(dots,scratch),paint(dots));
 assert.deepEqual(paint([],scratch),paint([]));
});

test('all distributions taper continuously to zero at their shared radius',()=>{
 for(const b of [-1,-.5,0,.5,1]){
  assert.equal(boundedRadiance(1,b),0);
  assert.equal(boundedRadiance(1.001,b),0);
  for(const delta of [.01,.001,.0001])assert.ok(boundedRadiance(1-delta,b)<delta*delta);
 }
 assert.equal(apertureEnvelope(0),1);
});
test('high intensity overlap has no abrupt new color at the common boundary',()=>{
 const size=513,spread=180,half=256;
 for(const bias of [-1,-.5,0,.5,1]){
  const field=dotProfile(size,spread,bias);
  const a={x:half-spread,y:half,color:[255,0,0]},b={x:half,y:half,color:[0,0,255]};
  for(const gain of [3,7,12,18]){
   const single=paintDots(field,[b],gain,0,new Uint8ClampedArray(size*size*4),spread);
   const both=paintDots(field,[a,b],gain,0,new Uint8ClampedArray(size*size*4),spread);
   // At the entering red halo edge, its contribution and the induced
   // change in the neighboring blue emitter vanish at displayed precision.
   for(let dx=-2;dx<=2;dx++){
    const j=4*(half*size+half+dx);
    assert.deepEqual(both.slice(j,j+4),single.slice(j,j+4));
   }
  }
 }
});
