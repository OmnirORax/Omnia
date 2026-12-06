import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_UI_EMISSION_V4,V4_INTENSITY_MAX,V4_RADIANCE_SCALE,validUiEmissionV4,v4Source,v4Output,v4OutputPeak,v4AddLight,v4GlowWeights} from '../src/properties/uiEmissionV4.ts';
import {DEFAULT_UI_EMISSION,activeUiEmission} from '../src/properties/uiEmission.ts';
import {imageV2Palette,validImageV2Settings} from '../src/scene/imageV2Settings.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {createStore} from '../src/core/store.ts';
import {validateWorld} from '../src/core/model.ts';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('one radiance source preserves chromatic proportions, can exceed white and lifts exact black',()=>{
 const rgb=[.98,.2,.05],s=v4Source(rgb,1);
 near(s[0],1.98);near(s[1]/s[0],rgb[1]/rgb[0]);near(s[2]/s[0],rgb[2]/rgb[0]);
 assert.deepEqual(v4Source([0,0,0],.25),[.25,.25,.25]);
 assert.deepEqual(v4Source([0,0,0],0),[0,0,0]);
 near(Math.max(...v4Source([1,.3,0],V4_INTENSITY_MAX)),V4_RADIANCE_SCALE);
 for(const compress of [false,true]){
  const display=v4Output(s,compress);
  assert.ok(Math.max(...display)<=1);
  near(display[1]/display[0],rgb[1]/rgb[0]);near(display[2]/display[0],rgb[2]/rgb[0]);
 }
});
test('soft shoulder has a continuous increasing response past the hard cap',()=>{
 near(v4OutputPeak(.5,true),.5);near(v4OutputPeak(.2,true),.2);
 near(v4OutputPeak(1.5,false),1);near(v4OutputPeak(3,false),1);
 assert.ok(v4OutputPeak(3,true)>v4OutputPeak(1.5,true));
 assert.ok(v4OutputPeak(3,true)<1);
});
test('additive light uses one scale across RGB and never exceeds channel headroom',()=>{
 for(const compress of [false,true]){
  for(const base of [[0,0,0],[.8,.1,.4],[.99999,.2,.5],[1,.1,.2]]){
   const light=[.9,.7,.2],out=v4AddLight(base,light,compress);
   assert.ok(out.every((c,i)=>c>=base[i]&&c<=1+1e-12));
   const scales=out.map((c,i)=>(c-base[i])/light[i]);
   near(scales[0],scales[1]);near(scales[1],scales[2]);
  }
  assert.deepEqual(v4AddLight([1,0,0],[0,.2,0],compress),[1,.2,0]);
  assert.deepEqual(v4AddLight([.5,.4,.3],[0,0,0],compress),[.5,.4,.3]);
 }
});
test('propagation is normalized and zero at zero intensity or spread',()=>{
 for(const i of [0,.2,.5,1,2]){
  const weights=v4GlowWeights(i,6);
  near(weights.reduce((a,b)=>a+b,0),Math.min(1,i));
  assert.ok(weights.every(w=>w>=0));
 }
 assert.deepEqual(v4GlowWeights(1,0),[0,0,0]);
});
test('V4 has independent saved values and V3 is restored after switching',()=>{
 const v3={...DEFAULT_UI_EMISSION,enabled:true,paleAmount:.2,fillGain:1.75,fillOffset:.4,backgroundOffset:.25};
 const v4={...DEFAULT_UI_EMISSION_V4,enabled:true,intensity:1.25,spread:3};
 assert.ok(validUiEmissionV4(v4));
 assert.equal(validUiEmissionV4({...v4,intensity:3}),false);
 assert.equal(validUiEmissionV4({...v4,outputMode:'other'}),false);
 const settings={uiEmission:v3,uiEmissionV4:v4,selectiveContrast:true};
 assert.ok(validImageV2Settings(settings));
 const p=imageV2Palette(settings);
 assert.deepEqual(p.uiEmissionV4,v4);assert.equal(p.uiEmission,undefined);assert.equal(p.selectiveContrast,undefined);
 assert.deepEqual(activeUiEmission(p).v4,v4);
 const restored=imageV2Palette({...settings,uiEmissionV4:{...v4,enabled:false}});
 // Switching restores surviving V3 controls; retired adjustments remain inert.
 assert.deepEqual(restored.uiEmission,{...v3,fillGain:1,fillOffset:0,backgroundOffset:0});assert.equal(restored.uiEmissionV4,undefined);
 const store=createStore({getItem:()=>null,setItem(){}});
 store.change(world=>configureImageColorRule(world,undefined,settings,true));
 store.change(world=>configureImageColorRule(world,undefined,{uiEmissionV4:{...v4,enabled:false}}));
 assert.deepEqual(store.world.appearance.imageColors.default.imageV2.uiEmission,v3);
 validateWorld(JSON.parse(JSON.stringify(store.world)));
});
