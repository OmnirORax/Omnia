import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_V3_GLOW,DEFAULT_UI_EMISSION,activeUiEmission,validV3Glow,v3Gain,v3GainAtPercent,v3GainPercent,v3IntensityMaximum} from '../src/properties/uiEmission.ts';
import {setV3IntensityStats,readV3IntensityStats,subscribeV3IntensityStats} from '../src/scene/uiEmissionIntensityStats.ts';
import {linear,srgb,response} from '../src/scene/bloomLabDot.mjs';
import {v3Bake} from '../src/scene/uiEmissionPropagationMath.mjs';
const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
test('removed controls cannot affect active settings from old saves',()=>{
 const old={...DEFAULT_UI_EMISSION,enabled:true,fillGain:1.75,fillOffset:.5,backgroundOffset:.25};
 const p=activeUiEmission({uiEmission:old});
 assert.equal(p.fillGain,1);assert.equal(p.fillOffset,0);assert.equal(p.backgroundOffset,0);
 assert.equal(old.fillGain,1.75);
 assert.ok(validV3Glow({...DEFAULT_V3_GLOW,gain:0}));
});
test('proportional gain preserves legacy stops, real zero and exact range endpoints',()=>{
 assert.equal(v3Gain({...DEFAULT_V3_GLOW,stops:3}),8);
 assert.equal(v3Gain({...DEFAULT_V3_GLOW,gain:0}),0);
 for(const max of [1,32,3294.6,2**60]){
  assert.equal(v3GainAtPercent(0,max),0);assert.equal(v3GainAtPercent(100,max),max);
  for(const p of [1,20,50,80,99])near(v3GainPercent(v3GainAtPercent(p,max),max),p);
 }
});
test('capped maximum is the last source to reach full linear RGB, not the brightest',()=>{
 const stats={minSource:linear(32/255),minRadiance:.002,maxRadiance:4,maxUniform:4};
 const s={...DEFAULT_V3_GLOW,cap:true,uniform:.2},max=v3IntensityMaximum(s,stats);
 for(const p of [stats.minSource,.25,1]){
  near(Math.min(1,max*p+s.uniform),1);
  near(Math.min(1,max*2*p+s.uniform),1);
 }
 assert.ok(.99*max*stats.minSource+s.uniform<1);
 assert.equal(v3IntensityMaximum({...s,uniform:1},stats),0);
 assert.equal(v3IntensityMaximum(s,{...stats,minSource:0}),0);
});
test('HDR endpoint is a one-code convergence bound, not a hard source cap',()=>{
 const stats={minSource:.01,minRadiance:.00001,maxRadiance:5,maxUniform:8};
 for(const highlight of [0,.5,1])for(const uniform of [0,2,8]){
  const s={...DEFAULT_V3_GLOW,highlight,uniform},gain=v3IntensityMaximum(s,stats);
  for(const source of [[.00001,0,.000003],[.2,1,.5],[5,5,0]]){
   const p=Math.max(...source),base=[1,0,.5],unit=[0,8,2];
   const lit=response(...source.map((v,i)=>gain*v+base[i]+uniform*unit[i]),highlight);
   const limit=source.map(v=>(1-highlight)*v/p+highlight);
   for(let c=0;c<3;c++)assert.ok(Math.abs(srgb(lit[c])-srgb(limit[c]))<=1/255+1e-9);
  }
 }
});
test('worker derives source and radiance statistics from occupied samples, supports zero gain',()=>{
 const raw=new Uint8Array([0,0,0,255,32,16,0,255,1,1,1,0,255,0,0,255]);
 const s={...DEFAULT_V3_GLOW,spread:0,cap:true,gain:0,uniform:0,sharp:false};
 const zero=v3Bake(raw,4,1,'joint',1,s);
 near(zero.stats.minSource,linear(32/255));
 assert.ok(zero.field.every(v=>v===0));
 const max=v3IntensityMaximum(s,zero.stats);
 const capped=v3Bake(raw,4,1,'joint',1,{...s,gain:max});
 near(capped.field[3],1,1e-7);near(capped.field[9],1,1e-7);
 const hdr=v3Bake(raw,4,1,'joint',1,{...s,cap:false});
 near(hdr.stats.minRadiance,linear(32/255),1e-7);near(hdr.stats.maxRadiance,1);near(hdr.stats.maxUniform,1);
});
test('live surfaces aggregate their weakest nonzero source and unregister when disposed',()=>{
 const a={},b={},s={minSource:.2,minRadiance:.01,maxRadiance:2,maxUniform:3};let events=0;
 const stop=subscribeV3IntensityStats(()=>events++);
 try{
  setV3IntensityStats(a,s);setV3IntensityStats(a,{...s});
  assert.equal(events,1);
  setV3IntensityStats(b,{...s,minSource:.1,minRadiance:.02,maxUniform:5});
  near(readV3IntensityStats().minSource,.1);near(readV3IntensityStats().minRadiance,.01);near(readV3IntensityStats().maxUniform,5);
  setV3IntensityStats(b);near(readV3IntensityStats().minSource,.2);
 }finally{setV3IntensityStats(a);setV3IntensityStats(b);stop();}
 assert.equal(readV3IntensityStats(),undefined);
});
