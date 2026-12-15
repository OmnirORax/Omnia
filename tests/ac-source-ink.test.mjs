import test from 'node:test';
import assert from 'node:assert/strict';
import {acSourceInkRGB,acSourceTuning,acInkMaterial,acMaterialDisplayRGB,acMaterialUniforms,acCoupledGlowRGB,acConditionalSaturationDelta} from '../src/properties/acSourceInk.ts';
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

test('conditional saturation uses the ordinary S/V offset and reverses only at combined hard walls',()=>{
 const epsilon=1/65535;
 const positive=acConditionalSaturationDelta(1,0,0,.25,true);
 assert.ok(Math.abs(positive-(.25+epsilon))<1e-12);
 const positiveSV=offsetEdgeSV(1,1,positive);
 assert.ok(Math.abs(positiveSV[0]-1)<1e-12);
 assert.ok(Math.abs(positiveSV[1]-(1-positive))<1e-12);
 assert.ok(Math.abs((positiveSV[0]+1-positiveSV[1])-(1+positive))<1e-12);

 const negative=acConditionalSaturationDelta(1,0,0,.25,false);
 assert.ok(Math.abs(negative-(-.25-epsilon))<1e-12);
 const negativeSV=offsetEdgeSV(1,1,negative);
 assert.ok(Math.abs(negativeSV[0]-(1+negative))<1e-12);
 assert.ok(Math.abs(negativeSV[1]-1)<1e-12);
 assert.ok(Math.abs((negativeSV[0]+1-negativeSV[1])-(1+negative))<1e-12);

 const upperWall=acConditionalSaturationDelta(2,0,0,.25,true);
 assert.ok(upperWall<0,"at q=2, positive correction must bounce negative");
 const upperWallSV=offsetEdgeSV(1,0,upperWall);
 assert.ok(Math.abs((upperWallSV[0]+1-upperWallSV[1])-(2+upperWall))<1e-12);

 const lowerWall=acConditionalSaturationDelta(0,0,0,.25,false);
 assert.ok(lowerWall>0,"at q=0, negative correction must bounce positive");
 const lowerWallSV=offsetEdgeSV(0,1,lowerWall);
 assert.ok(Math.abs((lowerWallSV[0]+1-lowerWallSV[1])-lowerWall)<1e-12);

 assert.equal(acConditionalSaturationDelta(1,0,0,.25,true,false),0);
 assert.equal(acConditionalSaturationDelta(1,0,0,0,true),0);
});

test('conditional document mode leaves shared CPU material unchanged and decouples its offset from coupled glow',()=>{
 const raw=[.8,.4,.2],conditional={...acInkMaterial(),saturation:1,fillGain:1,fillOffset:0,bwCutoff:0,neutralBlackOnly:false,paleAmount:0,edgeSaturationGap:.4,edgeHueGap:0,edgeExcludeBW:false,edgeSaturationGapConditional:true};
 const direct={...conditional,edgeSaturationGapConditional:false};
 const glowWithoutConditionalOffset={...conditional,edgeSaturationGap:0,edgeSaturationGapConditional:false};
 assert.deepEqual(acMaterialDisplayRGB(raw,conditional),acMaterialDisplayRGB(raw,direct));
 assert.deepEqual(acCoupledGlowRGB(raw,conditional),acCoupledGlowRGB(raw,glowWithoutConditionalOffset));
 assert.notDeepEqual(acCoupledGlowRGB(raw,conditional),acCoupledGlowRGB(raw,direct));
});
