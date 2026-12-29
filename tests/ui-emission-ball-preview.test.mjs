import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_AC_GLOW,DEFAULT_UI_EMISSION,acCoreModeDelta} from '../src/properties/uiEmission.ts';
import {diskKernelSampler,makeDiskKernel,makeTextKernel} from '../src/scene/bloomLabTextMath.mjs';
import {createEmissionBallRenderer,endpointSettings,previewEndpointKey,PREVIEW_SIZE,emissionOverlay,sourceRGB,previewRowSettings,stableEndpointBase,DEFAULT_EMITTER_ENDPOINTS} from '../src/scene/uiEmissionBallPreview.mjs';
const settings={...DEFAULT_UI_EMISSION,glow:{...DEFAULT_AC_GLOW,stops:3,spread:20}};
const highlight={id:'highlight',overrides:[{glow:{highlight:0}},{glow:{highlight:1}}]};
const intensity={id:'intensity',overrides:[{glow:{stops:-4}},{glow:{stops:18}}]};
test('endpoint overrides preserve every other setting',()=>{
 const a=endpointSettings(settings,highlight.overrides[1]);
 assert.deepEqual(a,{...settings,glow:{...settings.glow,highlight:1}});
 assert.equal(settings.glow.highlight,0);
 assert.equal(endpointSettings(settings,{fillGain:.5}).glow.stops,settings.glow.stops);
 assert.deepEqual(endpointSettings(settings,{glow:{uniform:8}}).glow,{...settings.glow,uniform:8});
});
test('sampled disk geometry agrees with the full lab kernel',()=>{
 for(const spread of [0,5,20])for(const bias of [-1,0,1]){
  const k=makeTextKernel(spread,bias),full=makeDiskKernel(k,20),sample=diskKernelSampler(k,20),r=full.radius,n=2*r+1;
  for(let y=-r;y<=r;y++)for(let x=-r;x<=r;x++)assert.equal(sample.at(x,y),full.values[(y+r)*n+x+r]);
 }
});
test('every row reacts only to the non-overridden settings; unchanged endpoints reuse pixels',()=>{
 const render=createEmissionBallRenderer(),a=render(settings,[highlight,intensity]);
 const b=render({...settings,glow:{...settings.glow,highlight:1}},[highlight,intensity]);
 assert.equal(a[0].pixels,b[0].pixels);assert.equal(a[1].pixels,b[1].pixels);
 assert.notEqual(a[3].key,b[3].key);
 assert.notDeepEqual(a[0].pixels,a[1].pixels);
 assert.equal(a[0].pixels.length,PREVIEW_SIZE**2*4);
 const c=render({...settings,glow:{...settings.glow,stops:0}},[highlight,intensity]);
 assert.notEqual(a[0].key,c[0].key);
 assert.equal(a[2].key,c[2].key);
 assert.equal(previewEndpointKey(settings,31),previewEndpointKey({...settings,enabled:true},31));
});
test('Khronos endpoints naturally coincide when nothing emits and differ at high radiance',()=>{
 const render=createEmissionBallRenderer();
 const dark={...settings,fillGain:0,fillOffset:0,glow:{...settings.glow,uniform:0}};
 const a=render(dark,[highlight]);
 assert.deepEqual(a[0].pixels,a[1].pixels);
 const b=render(settings,[highlight]);assert.notDeepEqual(b[0].pixels,b[1].pixels);
});

test('emission is transparent outside the ball and when no light is emitted',()=>{
 const render=createEmissionBallRenderer(),a=render(settings,[highlight]);
 for(const image of a){
  assert.equal(image.pixels[3],0);
  assert.equal(image.pixels[(PREVIEW_SIZE**2-1)*4+3],0);
  assert.ok(image.pixels[(Math.floor(PREVIEW_SIZE**2/2))*4+3]>0);
 }
 const dark={...settings,fillGain:0,fillOffset:0,glow:{...settings.glow,uniform:0}};
 assert.ok(render(dark,[highlight]).every(i=>i.pixels.every(v=>v===0)));
});
test('transparent signed overlay reconstructs the original reference response',()=>{
 for(const base of [0,.15,.5,1])for(const lit of [[0,0,0],[.1,.2,.9],[1,1,1],[base,base,base]]){
  const [r,g,b,a]=emissionOverlay(base,lit),alpha=a/255;
  for(const [i,v] of [r,g,b].entries())assert.ok(Math.abs(v/255*alpha+base*(1-alpha)-lit[i])<1e-12);
 }
});

test('stable endpoints ignore live settings while the current ball remains live',()=>{
 const render=createEmissionBallRenderer(),current={id:'current',current:true,size:65,overrides:[{}]};
 const rows=[current,highlight,intensity,{id:'distribution',overrides:[{glow:{distribution:-1}},{glow:{distribution:1}}]}];
 const a=render(settings,rows,false),changed={...settings,fillGain:.25,paleAmount:.8,glow:{...settings.glow,stops:-4,spread:5,highlight:1,cap:true}};
 const b=render(changed,rows,false);
 assert.equal(a[0].pixels.length,65**2*4);
 assert.notDeepEqual(a[0].pixels,b[0].pixels);
 for(let i=1;i<a.length;i++)assert.equal(a[i].pixels,b[i].pixels);
 // User-authored examples need not differ at every exposure; preserve the exact snapshots.
 assert.deepEqual(previewRowSettings(changed,current,false),[{...changed,glow:{...changed.glow,cap:false}}]);
 assert.deepEqual(previewRowSettings(changed,highlight,true).map(s=>s.glow.highlight),[0,1]);
 assert.equal(stableEndpointBase(highlight.overrides).glow.stops,3);
 const live=render(changed,rows,true);
 assert.equal(live[0].pixels,b[0].pixels);
 assert.notDeepEqual(live[1].pixels,b[1].pixels);
});

test('user-authored defaults preserve all ten exact endpoint configurations',()=>{
 const expected={
  stops:[[-4,0,180,-1,0,false,72,1.08,.98],[18,8,20,-1,0,false,72,1.08,.98]],
  uniform:[[-4,0,180,-1,0,false,72,1.08,.98],[-4,8,180,-1,0,false,72,1.08,.98]],
  spread:[[-4,3.75,20,-1,0,false,10,2,2],[-4,3.75,180,-1,0,false,11,2,2]],
  distribution:[[-4,0,180,-1,0,false,72,1.08,.98],[-4,0,180,1,0,false,72,1.08,.98]],
  highlight:[[-4,0,180,-1,0,false,72,1.08,.98],[-4,0,180,-1,1,false,72,1.08,.98]],
 };
 const ranges={stops:[-4,18],uniform:[0,8],spread:[0,180],distribution:[-1,1],highlight:[0,1]};
 const render=createEmissionBallRenderer(),current={id:'current',current:true,overrides:[{}]};
 for(const [key,ends] of Object.entries(expected)){
  const row={id:key,overrides:ranges[key].map(v=>({glow:{[key]:v}}))};
  const actual=previewRowSettings(settings,row,false);
  assert.deepEqual(actual,DEFAULT_EMITTER_ENDPOINTS[key]);
  for(let i=0;i<2;i++){
   const s=actual[i],g=s.glow;
   assert.deepEqual([g.stops,g.uniform,g.spread,g.distribution,g.highlight,g.cap,s.diameter,s.fillGain,s.saturation],ends[i]);
   assert.deepEqual({...s,glow:undefined,diameter:undefined,fillGain:undefined,saturation:undefined},{...DEFAULT_UI_EMISSION,enabled:true,backgroundBrightness:1,glow:undefined,diameter:undefined,fillGain:undefined,saturation:undefined});
   assert.equal(g.propagation,'joint');assert.equal(g.sharp,true);assert.equal(g.coreLock,true);
  }
  const images=render(settings,[row],false);
  for(let i=0;i<2;i++)assert.deepEqual(images[i].pixels,render(actual[i],[current],false)[0].pixels);
  assert.deepEqual(previewRowSettings(settings,row,true),row.overrides.map(p=>endpointSettings(settings,p)));
 }
 const pale={id:'pale',overrides:[{paleAmount:0},{paleAmount:.99}]};
 assert.deepEqual(previewRowSettings(settings,pale,false),pale.overrides.map(p=>endpointSettings(stableEndpointBase(pale.overrides),p)));
});

test('custom archetypes preserve the saved context and override only the selected endpoint',()=>{
 const reference={...settings,fillGain:.8,paleAmount:.1,glow:{...settings.glow,spread:60,distribution:1,highlight:1,stops:2,uniform:.4}};
 const row={...intensity,reference};
 const live={...settings,fillGain:.1,glow:{...settings.glow,spread:2,uniform:7}};
 assert.deepEqual(previewRowSettings(live,row,false),row.overrides.map(p=>endpointSettings(reference,p)));
 assert.deepEqual(previewRowSettings(live,row,true),row.overrides.map(p=>endpointSettings(live,p)));
 const render=createEmissionBallRenderer(),a=render(settings,[row],false),b=render(live,[row],false);
 assert.equal(a[0].pixels,b[0].pixels);assert.equal(a[1].pixels,b[1].pixels);
 assert.notDeepEqual(a[0].pixels,render(live,[intensity],false)[0].pixels);
 assert.equal(reference.glow.stops,2);
});

test('independent endpoint snapshots exactly reproduce the current preview without forcing slider extremes',()=>{
 const min={...settings,glow:{...settings.glow,stops:1,spread:30,distribution:1,highlight:0}};
 const max={...settings,glow:{...settings.glow,stops:5,spread:75,distribution:-1,highlight:1}};
 const row={...intensity,customEndpoints:[min,max]},current={id:'current',current:true,overrides:[{}]};
 const render=createEmissionBallRenderer();
 const stable=render(settings,[row],false);
 assert.deepEqual(previewRowSettings(settings,row,false),[min,max]);
 assert.deepEqual(stable[0].pixels,render(min,[current],false)[0].pixels);
 assert.deepEqual(stable[1].pixels,render(max,[current],false)[0].pixels);
 assert.deepEqual(previewRowSettings(settings,row,true),intensity.overrides.map(p=>endpointSettings(settings,p)));
 const single={...intensity,customEndpoints:[min,undefined]};
 assert.deepEqual(previewRowSettings(settings,single,false),[min,DEFAULT_EMITTER_ENDPOINTS.stops[1]]);
});

test('preview diameter changes the emitting disk and is preserved independently by saved endpoints',()=>{
 const small={...settings,diameter:1},large={...settings,diameter:72};
 const current={id:'current',current:true,overrides:[{}]};
 const render=createEmissionBallRenderer();
 const a=render(small,[current],false)[0],b=render(large,[current],false)[0];
 assert.notEqual(a.key,b.key);assert.notDeepEqual(a.pixels,b.pixels);
 assert.equal(previewEndpointKey(settings,31),previewEndpointKey({...settings,diameter:20},31));
 const stable=render(settings,[{...intensity,customEndpoints:[small,large]}],false);
 assert.deepEqual(stable[0].pixels,a.pixels);assert.deepEqual(stable[1].pixels,b.pixels);
 assert.deepEqual(previewRowSettings(large,highlight,true).map(s=>s.diameter),[72,72]);
});

test('Pale changes only the disk fill, not the inherited emission or outer halo',()=>{
 const a={...settings,paleAmount:0,glow:{...settings.glow,stops:-1}},b={...a,paleAmount:.99};
 assert.deepEqual(sourceRGB(a),sourceRGB(b));
 const render=createEmissionBallRenderer(),current={id:'current',current:true,overrides:[{}]};
 const p=render(a,[current],false)[0].pixels,q=render(b,[current],false)[0].pixels;
 const half=(PREVIEW_SIZE-1)/2,center=(half*PREVIEW_SIZE+half)*4,outer=(half*PREVIEW_SIZE+half+12)*4;
 assert.notDeepEqual(p.slice(center,center+4),q.slice(center,center+4));
 assert.deepEqual(p.slice(outer,outer+4),q.slice(outer,outer+4));
 assert.ok(p[outer+3]>0);
});

test('raw hue preview removes source white and invalidates only the affected preview',()=>{
 const rgb={...settings,saturation:.5,glow:{...settings.glow,sourceMode:'rgb'}};
 const hue={...rgb,glow:{...rgb.glow,sourceMode:'hue'}};
 assert.ok(Math.min(...sourceRGB(rgb))>0);
 assert.equal(Math.min(...sourceRGB(hue)),0);
 assert.ok(Math.abs(Math.max(...sourceRGB(hue))-Math.max(...sourceRGB(rgb)))<1e-12);
 assert.notEqual(previewEndpointKey(rgb,31),previewEndpointKey(hue,31));
 const render=createEmissionBallRenderer(),current={id:'current',current:true,overrides:[{}]};
 assert.notDeepEqual(render(rgb,[current],false)[0].pixels,render(hue,[current],false)[0].pixels);
});

test('retired source cap cannot affect current or saved endpoint preview pixels',()=>{
 const current={id:'current',current:true,overrides:[{}]};
 const old={...settings,glow:{...settings.glow,cap:true}};
 const render=createEmissionBallRenderer();
 const a=render(settings,[current],false)[0],b=render(old,[current],false)[0];
 assert.equal(a.key,b.key);assert.equal(a.pixels,b.pixels);
 const row={...intensity,customEndpoints:[old,settings]};
 const ends=render(settings,[row],false);
 assert.equal(ends[0].pixels,ends[1].pixels);
});

test('independent core slider changes actual preview pixels without touching the halo',()=>{
 const render=createEmissionBallRenderer(),current={id:'current',current:true,overrides:[{}]};
 const a={...settings,glow:{...settings.glow,coreLock:false,coreIndependent:true,coreStops:18,coreUniform:8,coreLevel:0}};
 const b={...a,glow:{...a.glow,coreLevel:1}};
 const p=render(a,[current],false)[0],q=render(b,[current],false)[0];
 assert.notEqual(p.key,q.key);
 const half=(PREVIEW_SIZE-1)/2,center=(half*PREVIEW_SIZE+half)*4,outer=(half*PREVIEW_SIZE+half+12)*4;
 assert.notDeepEqual(p.pixels.slice(center,center+4),q.pixels.slice(center,center+4));
 assert.deepEqual(p.pixels.slice(outer,outer+4),q.pixels.slice(outer,outer+4));
});

test('standalone emitter preview does not sample the destination background in global mode',()=>{
 const render=createEmissionBallRenderer(),current={id:'current',current:true,overrides:[{}]};
 const a=render({...settings,backgroundMode:'global',backgroundBrightness:0},[current],false)[0];
 const b=render({...settings,backgroundMode:'global',backgroundBrightness:1},[current],false)[0];
 assert.deepEqual(a.pixels,b.pixels);
});

test('protected current keeps the center of the preview unchanged as halo controls change',()=>{
 const start={...DEFAULT_AC_GLOW,coreLock:false,stops:1,uniform:.5,highlight:.25,spread:20};
 const glow={...start,...acCoreModeDelta(start,'protectedCurrent')};
 const a={...settings,glow},b={...a,glow:{...glow,stops:8,uniform:3,highlight:1,spread:20}};
 const current={id:'current',current:true,overrides:[{}]},render=createEmissionBallRenderer();
 const first=render(a,[current],false)[0],next=render(b,[current],false)[0],center=Math.floor(PREVIEW_SIZE**2/2)*4;
 assert.deepEqual(first.pixels.slice(center,center+4),next.pixels.slice(center,center+4));
 assert.notDeepEqual(first.pixels,next.pixels);
});
