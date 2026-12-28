import test from 'node:test';
import assert from 'node:assert/strict';
import {acBake,acKernel,acCoverageMass,acTextAccumulationScale} from '../src/scene/uiEmissionPropagationMath.mjs';
import {makeTextKernel,packTextSource,packCappedTextSource,scatterText} from '../src/scene/bloomLabTextMath.mjs';
import {DEFAULT_AC_GLOW,validACGlow,DEFAULT_UI_EMISSION,validUiEmission,activeACGlow} from '../src/properties/uiEmission.ts';
const near=(a,b,tol=2e-5)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
test('AC retains compatibility with old settings and has two isolated backends',()=>{
 assert.ok(validUiEmission(DEFAULT_UI_EMISSION));
 assert.equal(activeACGlow(DEFAULT_UI_EMISSION),undefined);
 assert.deepEqual(activeACGlow({...DEFAULT_UI_EMISSION,enabled:true}),DEFAULT_AC_GLOW);
 assert.ok(validACGlow({...DEFAULT_AC_GLOW,propagation:'separate'}));
 assert.equal(validACGlow({...DEFAULT_AC_GLOW,spread:181}),false);
});
test('joint propagation matches lab including tile seams, edges, source cap and both bases',()=>{
 const w=540,h=13,raw=new Uint8Array(w*h*4),mask=new Float32Array(w*h);
 for(const [x,y,c,a] of [[0,0,[255,0,0],255],[501,7,[0,0,255],128],[510,6,[255,255,0],255],[539,12,[64,128,0],255]]){
  const i=y*w+x;raw.set([...c,a],4*i);mask[i]=a/255;
 }
 for(const cap of [false,true])for(const distribution of [-1,0,1]){
  const s={...DEFAULT_AC_GLOW,spread:9,distribution,cap,stops:3,uniform:.5};
  const k=makeTextKernel(s.spread,distribution),a=acBake(raw,w,h,'joint',1,s);
  const expected=scatterText(cap?packCappedTextSource(raw,mask,s):packTextSource(raw,mask),w,h,k);
  for(let i=0;i<expected.length;i++)near(a.field[i],expected[i]);
  if(!cap){const u=scatterText(packTextSource(raw,mask,true),w,h,k);for(let i=0;i<u.length;i++)near(a.uniformField[i],u[i]);}
 }
});
test('separate and joint agree for constant colors, but not generally',()=>{
 const w=31,h=25,raw=new Uint8Array(w*h*4);
 for(let i=0;i<w*h;i++)raw.set([0,0,255,i===12*w+13?255:0],4*i);
 const s={...DEFAULT_AC_GLOW,spread:6};
 const a=acBake(raw,w,h,'joint',1,s),g=acBake(raw,w,h,'coverage',1,s),c=acBake(raw,w,h,'color',1,s);
 for(let i=0;i<w*h;i++)near(a.field[3*i+2],g.field[3*i]*c.field[3*i+2]);
 for(let y=0;y<h;y++)for(let x=15;x<w;x++){const i=4*(y*w+x);raw[i]=255;raw[i+2]=0;}
 const b=acBake(raw,w,h,'joint',1,s),d=acBake(raw,w,h,'color',1,s),i=12*w+15;
 near(b.field[3*i],0);assert.ok(g.field[3*i]*d.field[3*i]>0);
 near(acKernel(6,-1,1,'color').values.reduce((a,b)=>a+b,0),1);
});

test('joint convolution carries exact scalar glyph mass without another FFT',()=>{
 const w=17,h=11,raw=new Uint8Array(w*h*4);
 for(let i=0;i<w*h;i++)raw.set([i%255,(i*3)%255,(i*7)%255,i%4===0?255:i%5===0?128:0],4*i);
 for(const spread of [0,5])for(const cap of [false,true]){
  const s={...DEFAULT_AC_GLOW,spread,cap};
  const joint=acBake(raw,w,h,'joint',1,s),coverage=acBake(raw,w,h,'coverage',1,s);
  for(let i=0;i<w*h;i++)near(joint.coverageField[i],coverage.field[3*i]);
 }
});

test('locked accumulation budget constrains even sparse emitters before a local ceiling is reached',()=>{
 const limit=acCoverageMass(4,-1);
 for(const bias of [-1,0,1])for(const spread of [4,20,40]){
  const mass=acCoverageMass(spread,bias),scale=acTextAccumulationScale(spread,bias,limit);
  near(mass*scale,Math.min(mass,limit));
  assert.equal(acTextAccumulationScale(spread,bias,null),1);
 }
 assert.equal(acTextAccumulationScale(4,-1,limit),1);
 assert.ok(acTextAccumulationScale(40,-1,limit)<1);
 // Fractional antialiased coverage guarantees a nonzero emitter below the ceiling.
 const raw=new Uint8Array(4*17*17);raw.set([255,0,0,1],4*(8*17+8));
 const g={...DEFAULT_AC_GLOW,spread:40};
 const joint=acBake(raw,17,17,'joint',1,g);
 const i=8*17+8;
 assert.ok(joint.coverageField[i]>0&&joint.coverageField[i]<limit);
 assert.ok(joint.field[3*i]*acTextAccumulationScale(40,-1,limit)<joint.field[3*i]);
});

// The production CPU reference establishes the pre-response superposition
// invariant independently of any GPU accumulation implementation.
test('independently translated disjoint sources preserve joint radiance and mass',()=>{
 const size=17,w=32,h=30;
 function emitter(rgb){
  const pixels=new Uint8Array(size*size*4);
  for(let y=7;y<=8;y++)for(let x=7;x<=8;x++)pixels.set([...rgb,x===7?255:128],4*(y*size+x));
  return pixels;
 }
 const red=emitter([255,32,0]),blue=emitter([0,64,255]),a=[3,5];
 for(const cap of [false,true]){
  const settings={...DEFAULT_AC_GLOW,spread:5,distribution:-.5,stops:1,uniform:.2,cap};
  const fixed=acBake(red,size,size,'joint',1,settings),moving=acBake(blue,size,size,'joint',1,settings);
  for(const b of [[8,5],[9,7]]){
   const raw=new Uint8Array(w*h*4);
   for(const [src,pos] of [[red,a],[blue,b]])for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=4*(y*size+x);if(src[i+3])raw.set(src.subarray(i,i+4),4*((y+pos[1])*w+x+pos[0]));
   }
   const expected=acBake(raw,w,h,'joint',1,settings);
   const at=(field,pos,x,y,channels,c)=>{
    x-=pos[0];y-=pos[1];
    return x>=0&&y>=0&&x<size&&y<size?field[channels*(y*size+x)+c]:0;
   };
   let overlap=0;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    for(const key of ['field','coverageField',...(!cap?['uniformField']:[])]){
     const n=key==='coverageField'?1:3;
     for(let c=0;c<n;c++)near(at(fixed[key],a,x,y,n,c)+at(moving[key],b,x,y,n,c),expected[key][n*i+c]);
    }
    if(at(fixed.field,a,x,y,3,0)>.01&&at(moving.field,b,x,y,3,2)>.01)overlap++;
   }
   assert.ok(overlap>0,'the propagated fields must overlap');
  }
 }
});
