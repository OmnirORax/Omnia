import test from 'node:test';
import assert from 'node:assert/strict';
import {acSourceInkRGB,acSourceTuning,acInkMaterial,acMaterialDisplayRGB,acMaterialUniforms,acCoupledGlowRGB,acConditionalSaturationDelta,validACInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta} from '../src/properties/acSourceInk.ts';
import {DEFAULT_UI_EMISSION,uiVisibleColorSource,acBWThreshold,acBlackOnly} from '../src/properties/uiEmission.ts';
import {toLinear,toDisplay} from '../src/scene/bloomLabMath.mjs';
import {offsetEdgeSV} from '../src/properties/uiEdgeContrast.ts';

test('canonical material source response preserves the previous native formula',()=>{
 for(const rgb of [[0,0,0],[1,1,1],[.2,.3,.4],[.99,.9,.9],[.1,0,0],[1,.5,.2]])
 for(const fillGain of [0,.5,1,2])for(const fillOffset of [0,.2,1])
 for(const saturation of [0,.5,1,1.5,2])for(const bwCutoff of [0,.17,1])
 for(const neutralBlackOnly of [false,true]){
  const settings={...DEFAULT_UI_EMISSION,fillGain,fillOffset,saturation,bwCutoff,neutralBlackOnly};
  const source=uiVisibleColorSource(rgb,true,acBWThreshold(settings),acBlackOnly(settings));
  const hi=Math.max(...source),lo=Math.min(...source);
  const adjusted=source.map(v=>saturation<=1?hi+(v-hi)*saturation:hi>lo?v+((v-lo)*hi/(hi-lo)-v)*(saturation-1):v);
  const linear=adjusted.map(toLinear),peak=Math.max(...linear),target=Math.max(0,Math.min(1,peak*fillGain+fillOffset));
  const expected=(peak>0?linear.map(v=>v*target/peak):[target,target,target]).map(toDisplay);
  assert.deepEqual(acSourceInkRGB(rgb,acSourceTuning(settings)),expected);
 }
});
test('fixed carrier color replaces sampled image color before material response',()=>{
 const material={...acInkMaterial(),color:'#ff0000',fillGain:1,fillOffset:0,saturation:1,bwCutoff:0,neutralBlackOnly:false,paleAmount:0,edgeSaturationGap:0,edgeHueGap:0,edgeExcludeBW:false};
 const rendered=acMaterialDisplayRGB([0,1,0],material);
 assert.ok(rendered.every((value,index)=>Math.abs(value-[1,0,0][index])<1e-12));
 const uniforms=acMaterialUniforms(material,material);
 assert.equal(uniforms.hasColor,true);assert.deepEqual(uniforms.color,[1,0,0]);
});

test('independent source profiles cannot mutate their shared input or one another',()=>{
 const source=Object.freeze([.9,.4,.1]),base=acSourceTuning(),before=acSourceInkRGB(source,base);
 const contour={...base,saturation:0,fillGain:.4};
 const after=acSourceInkRGB(source,contour);
 assert.equal(after[0],after[1]);assert.equal(after[1],after[2]);
 assert.notDeepEqual(after,before);
 assert.deepEqual(acSourceInkRGB(source,base),before);
 assert.deepEqual(source,[.9,.4,.1]);
});

test('adaptive glow contrast uses ordinary saturation and brightness overflow only when needed',()=>{
 const gap=.25, red=[1,0,0], hsv=[0,1,1];
 const darken=acConditionalSaturationDelta(hsv,red,gap);
 assert.ok(Math.abs(darken-gap)<.0001);
 const [s,v]=offsetEdgeSV(1,1,darken);
 assert.equal(s,1);assert.ok(Math.abs(v-.75)<.0001);
 const desaturate=acConditionalSaturationDelta(hsv,red,-gap);
 assert.ok(Math.abs(desaturate+gap)<.0001);
 assert.ok(Math.abs(offsetEdgeSV(1,1,desaturate)[0]-.75)<.0001);
 assert.equal(acConditionalSaturationDelta(hsv,[.6,0,0],gap),0);
 assert.equal(acConditionalSaturationDelta(hsv,[0,1,0],gap),0);
 assert.equal(acConditionalSaturationDelta(hsv,[0,0,0],gap),0);
 assert.equal(acConditionalSaturationDelta(hsv,red,0),0);
 // Accumulation can independently bring a formerly readable color inside the range.
 const weak=acConditionalSaturationDelta(hsv,[.7,0,0],gap);
 const strong=acConditionalSaturationDelta(hsv,[.95,0,0],gap);
 assert.equal(weak,0);assert.ok(Math.abs(strong-(.25*.95+.05))<.0001);
 // White cannot be lightened further, so negative preference bounces.
 assert.ok(acConditionalSaturationDelta([0,0,1],[1,1,1],-gap)>0);
 // Dark ink cannot be darkened enough: reverse towards greater brightness.
 assert.ok(acConditionalSaturationDelta([0,0,0],[0,0,0],gap,true)<0);
 assert.ok(acConditionalSaturationDelta([0,0,.95],[.95,.95,.95],-gap,true)>0);
});

test('adaptive glow contrast scales each local target independently at the same slider value',()=>{
 const gap=.41;
 for(const [brightness,expected] of [[1,.41],[.5,.205],[.2,.082],[.0731707317,.03],[.01,.0205]]){
  const delta=acConditionalSaturationDelta([0,0,brightness],[brightness,brightness,brightness],gap,true);
  // The floor can require reversal if the ink cannot darken far enough.
  assert.ok(Math.abs(Math.abs(delta)-expected)<.0001,`brightness ${brightness}: ${delta}`);
 }
 assert.equal(acConditionalSaturationDelta([0,0,.1],[.07,.07,.07],gap,true),0);
});

test('conditional document mode leaves shared CPU material unchanged and decouples its offset from coupled glow',()=>{
 const raw=[.8,.4,.2],conditional={...acInkMaterial(),saturation:1,fillGain:1,fillOffset:0,bwCutoff:0,neutralBlackOnly:false,paleAmount:0,edgeSaturationGap:.4,edgeHueGap:0,edgeExcludeBW:false,edgeSaturationGapConditional:true};
 const direct={...conditional,edgeSaturationGapConditional:false};
 const glowWithoutConditionalOffset={...conditional,edgeSaturationGap:0,edgeSaturationGapConditional:false};
 assert.deepEqual(acMaterialDisplayRGB(raw,conditional),acMaterialDisplayRGB(raw,direct));
 assert.deepEqual(acCoupledGlowRGB(raw,conditional),acCoupledGlowRGB(raw,glowWithoutConditionalOffset));
 assert.notDeepEqual(acCoupledGlowRGB(raw,conditional),acCoupledGlowRGB(raw,direct));
});

test('adaptive boundary threshold inherits 50 percent and round-trips both limits',()=>{
 const {adaptiveContrastThreshold:removed,...legacy}=acInkMaterial();
 assert.equal(validACInkMaterial(legacy),true);
 assert.equal(resolveACInkDelta(legacy).adaptiveContrastThreshold,.5);
 for(const value of [0,.5,1]){
  const delta=editACInkDelta(legacy,{}, {adaptiveContrastThreshold:value});
  assert.equal(validACInkDelta(delta),true);
  assert.equal(resolveACInkDelta(legacy,delta).adaptiveContrastThreshold,value);
  assert.equal(validACInkMaterial({...legacy,adaptiveContrastThreshold:value}),true);
 }
 assert.equal(validACInkMaterial({...legacy,adaptiveContrastThreshold:1.01}),false);
});
